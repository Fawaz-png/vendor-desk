import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { user } from "@/db/schema/auth";
import {
    deliveryZones,
    financialAccounts,
    vendors,
} from "@/db/schema/identity";
import {
    inventoryMovements,
    productPriceTiers,
    products,
    productVariants,
} from "@/db/schema/catalog";
import { customers, orderItems, orders } from "@/db/schema/sales";
import { auditLogs, ledgerEntries } from "@/db/schema/finance";
import { assignDispatchAndQuote } from "./service";
import { assignDispatchAndQuoteSchema } from "./validators";
import {
    confirmCustomerDelivery,
    createStorefrontOrder,
    releaseExpiredReservations,
    submitStorefrontPaymentProof,
} from "./storefront-service";
import { lookupPublicOrderToken } from "./storefront-queries";
import {
    createStorefrontOrderSchema,
    submitPaymentProofSchema,
} from "./storefront-validators";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("storefront checkout, expiry & dispatch integration", () => {
    const testUserId = `test-sf-user-${crypto.randomUUID()}`;
    const slug = `sf-test-${crypto.randomUUID().slice(0, 8)}`;
    let vendorId = "";
    let accountId = "";
    let zoneId = "";
    let variantId = "";

    beforeAll(async () => {
        await db.insert(user).values({
            id: testUserId,
            name: "Storefront Test Owner",
            email: `${slug}@vendordesk.test`,
            emailVerified: true,
        });

        const [vendor] = await db
            .insert(vendors)
            .values({
                createdByUserId: testUserId,
                businessName: "Storefront Test Shop",
                slug,
                orderPrefix: "SFT",
                nextOrderSeq: 1001,
            })
            .returning();
        vendorId = vendor.id;

        const [account] = await db
            .insert(financialAccounts)
            .values({
                vendorId,
                name: "Checkout Bank",
                type: "BANK",
                bankName: "GTBank",
                accountNumber: "0123456789",
                isDefaultCheckout: true,
            })
            .returning();
        accountId = account.id;

        const [zone] = await db
            .insert(deliveryZones)
            .values({
                vendorId,
                name: "Lekki Phase 1",
                feeKobo: 350_000, // ₦3,500
            })
            .returning();
        zoneId = zone.id;

        const [product] = await db
            .insert(products)
            .values({
                vendorId,
                name: "Glow Drip Lip Oil",
                type: "PRODUCT",
                status: "ACTIVE",
            })
            .returning();

        const [variant] = await db
            .insert(productVariants)
            .values({
                vendorId,
                productId: product.id,
                label: "Peach",
                isDefault: true,
                sellingPriceKobo: 450_000, // ₦4,500
                costPriceKobo: 200_000,
                trackStock: true,
                allowBackorder: false,
                stockQuantity: 10,
                reservedQuantity: 0,
            })
            .returning();
        variantId = variant.id;
    });

    afterAll(async () => {
        if (!vendorId) return;
        await db.delete(auditLogs).where(eq(auditLogs.vendorId, vendorId));
        await db
            .delete(inventoryMovements)
            .where(eq(inventoryMovements.vendorId, vendorId));
        await db.delete(ledgerEntries).where(eq(ledgerEntries.vendorId, vendorId));
        await db.delete(orderItems).where(eq(orderItems.vendorId, vendorId));
        await db.delete(orders).where(eq(orders.vendorId, vendorId));
        await db.delete(customers).where(eq(customers.vendorId, vendorId));
        await db
            .delete(productPriceTiers)
            .where(eq(productPriceTiers.vendorId, vendorId));
        await db
            .delete(productVariants)
            .where(eq(productVariants.vendorId, vendorId));
        await db.delete(products).where(eq(products.vendorId, vendorId));
        await db.delete(deliveryZones).where(eq(deliveryZones.vendorId, vendorId));
        await db
            .delete(financialAccounts)
            .where(eq(financialAccounts.vendorId, vendorId));
        await db.delete(vendors).where(eq(vendors.id, vendorId));
        await db.delete(user).where(eq(user.id, testUserId));
    });

    it("releases expired unpaid holds while protecting orders with submitted payment proof", async () => {
        // Order 1: Ghost buyer — will expire
        const ghostOrder = await createStorefrontOrder(
            createStorefrontOrderSchema.parse({
                slug,
                customerName: "Ghost Buyer",
                customerPhone: "08011112222",
                fulfillmentMode: "PAY_RIDER_DIRECTLY",
                deliveryAddress: "Yaba",
                items: [{ variantId, quantity: 4 }],
            }),
        );

        // Order 2: Legit buyer — submits USSD payment proof
        const legitOrder = await createStorefrontOrder(
            createStorefrontOrderSchema.parse({
                slug,
                customerName: "Zainab",
                customerPhone: "08064419021",
                fulfillmentMode: "FIXED_ZONE",
                deliveryZoneId: zoneId,
                deliveryAddress: "14 Admiralty Way",
                items: [{ variantId, quantity: 2 }],
            }),
        );

        // Verify server resolved fixed zone fee: 2 * 450,000 + 350,000 = 1,250,000
        expect(legitOrder.totalKobo).toBe(1_250_000);

        // Submit mandatory proof on Order 2 (clears reservationExpiresAt)
        await submitStorefrontPaymentProof(
            submitPaymentProofSchema.parse({
                slug,
                trackingToken: legitOrder.trackingToken,
                proofMode: "USSD_OR_THIRD_PARTY",
                senderName: "Chinedu Okafor",
                senderBank: "OPay",
            }),
        );

        // Backdate Order 1's expiry into the past and trigger lazy expiry
        await db
            .update(orders)
            .set({ reservationExpiresAt: new Date(Date.now() - 60_000) })
            .where(eq(orders.id, ghostOrder.id));

        const releasedCount = await releaseExpiredReservations(vendorId);
        expect(releasedCount).toBe(1);

        // Ghost order is cancelled; only Legit order's 2 units remain reserved
        const [variant] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, variantId));
        expect(variant.stockQuantity).toBe(10);
        expect(variant.reservedQuantity).toBe(2);

        // Order lookup matches Zainab's phone and rejects wrong phone
        expect(
            await lookupPublicOrderToken(slug, legitOrder.orderCode, "0806 441 9021"),
        ).toBe(legitOrder.trackingToken);
        expect(
            await lookupPublicOrderToken(slug, legitOrder.orderCode, "08099999999"),
        ).toBeNull();

        // Assign rider with BUYER_PAYS_RIDER -> riderFeeKobo stored, totalKobo unchanged, stock deducted
        const dispatched = await assignDispatchAndQuote(
            { vendorId, userId: testUserId },
            assignDispatchAndQuoteSchema.parse({
                orderId: legitOrder.id,
                riderName: "Musa",
                riderPhone: "0803 555 0000",
                estimatedDeliveryNote: "Today 3 PM",
                feeCollection: "BUYER_PAYS_RIDER",
                deliveryFeeKobo: 250_000,
                markDispatched: true,
                vendorPaidRider: {
                    accountId,
                    amountKobo: 250_000,
                    paymentMethod: "BANK_TRANSFER",
                },
            }),
        );

        expect(dispatched.totalKobo).toBe(1_250_000); // NOT inflated
        expect(dispatched.riderFeeKobo).toBe(250_000);
        expect(dispatched.fulfillmentStatus).toBe("DISPATCHED");
        expect(dispatched.stockState).toBe("DEDUCTED");

        const payouts = await db
            .select()
            .from(ledgerEntries)
            .where(eq(ledgerEntries.orderId, legitOrder.id));
        expect(payouts.some((p) => p.entryType === "RIDER_PAYOUT")).toBe(true);

        // Buyer confirms delivery on public tracking page -> COMPLETED
        await confirmCustomerDelivery(slug, legitOrder.trackingToken);
        const [finalOrder] = await db
            .select()
            .from(orders)
            .where(eq(orders.id, legitOrder.id));
        expect(finalOrder.fulfillmentStatus).toBe("COMPLETED");
        expect(finalOrder.customerConfirmedDeliveryAt).not.toBeNull();
    });
});