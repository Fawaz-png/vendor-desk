import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { user } from "@/db/schema/auth";
import { financialAccounts, vendors } from "@/db/schema/identity";
import {
    inventoryMovements,
    productPriceTiers,
    products,
    productVariants,
} from "@/db/schema/catalog";
import { customers, orderItems, orders } from "@/db/schema/sales";
import { auditLogs, ledgerEntries } from "@/db/schema/finance";
import {
    cancelOrder,
    createOrder,
    recordOrderPayment,
    SalesServiceError,
    updateFulfillmentStatus,
} from "./service";
import {
    cancelOrderSchema,
    createOrderSchema,
    recordOrderPaymentSchema,
    updateFulfillmentStatusSchema,
} from "./validators";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("sales service integration", () => {
    const testUserId = `test-sales-user-${crypto.randomUUID()}`;
    let vendorId = "";
    let accountId = "";
    let trackedVariantId = "";
    let uncostedVariantId = "";

    beforeAll(async () => {
        const suffix = crypto.randomUUID().slice(0, 8);

        await db.insert(user).values({
            id: testUserId,
            name: "Sales Test Owner",
            email: `sales-test-${suffix}@vendordesk.test`,
            emailVerified: true,
        });

        const [vendor] = await db
            .insert(vendors)
            .values({
                createdByUserId: testUserId,
                businessName: "Sales Test Shop",
                slug: `sales-test-shop-${suffix}`,
                orderPrefix: "TST",
                nextOrderSeq: 1001,
            })
            .returning();
        vendorId = vendor.id;

        const [account] = await db
            .insert(financialAccounts)
            .values({
                vendorId,
                name: "Main Bank",
                type: "BANK",
                isDefaultCheckout: true,
            })
            .returning();
        accountId = account.id;

        const [product] = await db
            .insert(products)
            .values({
                vendorId,
                name: "Velvet Lip Gloss",
                type: "PRODUCT",
                status: "ACTIVE",
                unit: "bottle",
            })
            .returning();

        const [v1] = await db
            .insert(productVariants)
            .values({
                vendorId,
                productId: product.id,
                label: "Berry Red",
                isDefault: true,
                sellingPriceKobo: 500_000, // ₦5,000
                costPriceKobo: 250_000, // ₦2,500
                trackStock: true,
                allowBackorder: false,
                stockQuantity: 10,
                reservedQuantity: 0,
            })
            .returning();
        trackedVariantId = v1.id;

        await db.insert(productPriceTiers).values({
            vendorId,
            variantId: trackedVariantId,
            minQty: 5,
            unitPriceKobo: 450_000, // ₦4,500 each for 5+
            label: "5-pack",
        });

        const [v2] = await db
            .insert(productVariants)
            .values({
                vendorId,
                productId: product.id,
                label: "Clear (No Cost Yet)",
                isDefault: false,
                sellingPriceKobo: 400_000,
                costPriceKobo: null,
                trackStock: false,
                stockQuantity: 0,
                reservedQuantity: 0,
            })
            .returning();
        uncostedVariantId = v2.id;
    });

    afterAll(async () => {
        if (!vendorId) return;
        // Delete in strict reverse FK order (all FKs use ON DELETE RESTRICT)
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
        await db
            .delete(financialAccounts)
            .where(eq(financialAccounts.vendorId, vendorId));
        await db.delete(vendors).where(eq(vendors.id, vendorId));
        await db.delete(user).where(eq(user.id, testUserId));
    });

    it("reserves stock on UNFULFILLED order, applies bulk tier, preserves null cost, and records part-payment", async () => {
        const ctx = { vendorId, userId: testUserId };

        const order = await createOrder(
            ctx,
            createOrderSchema.parse({
                customer: {
                    name: "Adaeze",
                    phone: "0803 000 1111",
                },
                deliveryAddress: "Lekki Phase 1",
                deliveryFeeKobo: 200_000,
                items: [
                    { variantId: trackedVariantId, quantity: 6 }, // qualifies for ₦4,500 tier = 2,700,000
                    { variantId: uncostedVariantId, quantity: 1 }, // 400,000 with null cost
                ],
                payments: [
                    {
                        accountId,
                        amountKobo: 1_500_000,
                        paymentMethod: "BANK_TRANSFER",
                    },
                ],
            }),
        );

        expect(order.orderCode).toBe("TST-1001");
        expect(order.subtotalKobo).toBe(3_100_000);
        expect(order.totalKobo).toBe(3_300_000);
        expect(order.amountPaidKobo).toBe(1_500_000);
        expect(order.paymentStatus).toBe("PART_PAID");
        expect(order.stockState).toBe("RESERVED");

        // Verify variant stock is reserved, NOT physically deducted yet
        const [variant] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, trackedVariantId));
        expect(variant.stockQuantity).toBe(10);
        expect(variant.reservedQuantity).toBe(6);

        // Verify null unitCostKobo stayed null (not coerced to 0)
        const items = await db
            .select()
            .from(orderItems)
            .where(eq(orderItems.orderId, order.id));
        const uncostedLine = items.find((i) => i.variantId === uncostedVariantId);
        expect(uncostedLine?.unitCostKobo).toBeNull();

        // Verify progressive capture saved defaultAddress on the new customer
        const [cust] = await db
            .select()
            .from(customers)
            .where(eq(customers.id, order.customerId));
        expect(cust.phone).toBe("08030001111");
        expect(cust.defaultAddress).toBe("Lekki Phase 1");

        // Verify a second order asking for 5 units fails (only 10 - 6 = 4 available)
        await expect(
            createOrder(
                ctx,
                createOrderSchema.parse({
                    customer: { name: "Second Buyer" },
                    items: [{ variantId: trackedVariantId, quantity: 5 }],
                }),
            ),
        ).rejects.toMatchObject({
            name: "SalesServiceError",
            code: "INSUFFICIENT_STOCK",
        } satisfies Partial<SalesServiceError>);

        // Record remaining balance payment (1,800,000) -> PAID
        const paidOrder = await recordOrderPayment(
            ctx,
            recordOrderPaymentSchema.parse({
                orderId: order.id,
                accountId,
                amountKobo: 1_800_000,
                paymentMethod: "CASH",
            }),
        );
        expect(paidOrder.paymentStatus).toBe("PAID");
        expect(paidOrder.amountPaidKobo).toBe(3_300_000);

        // Dispatching moves RESERVED -> DEDUCTED and writes SALE inventory movement
        const dispatched = await updateFulfillmentStatus(
            ctx,
            updateFulfillmentStatusSchema.parse({
                orderId: order.id,
                fulfillmentStatus: "DISPATCHED",
            }),
        );
        expect(dispatched.stockState).toBe("DEDUCTED");

        const [afterDispatch] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, trackedVariantId));
        expect(afterDispatch.stockQuantity).toBe(4);
        expect(afterDispatch.reservedQuantity).toBe(0);

        const saleMovements = await db
            .select()
            .from(inventoryMovements)
            .where(eq(inventoryMovements.orderId, order.id));
        expect(saleMovements).toHaveLength(1);
        expect(saleMovements[0].reason).toBe("SALE");
        expect(saleMovements[0].changeQty).toBe(-6);

        // Cancelling the DEDUCTED order restores stock + writes ORDER_CANCELLED + inline refund
        const cancelled = await cancelOrder(
            ctx,
            cancelOrderSchema.parse({
                orderId: order.id,
                cancelReason: "Customer requested cancellation",
                refund: {
                    accountId,
                    amountKobo: 3_300_000,
                    paymentMethod: "BANK_TRANSFER",
                },
            }),
        );
        expect(cancelled.fulfillmentStatus).toBe("CANCELLED");
        expect(cancelled.stockState).toBe("NONE");
        expect(cancelled.paymentStatus).toBe("REFUNDED");

        const [afterCancel] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, trackedVariantId));
        expect(afterCancel.stockQuantity).toBe(10);
        expect(afterCancel.reservedQuantity).toBe(0);

        const ledgerRows = await db
            .select()
            .from(ledgerEntries)
            .where(eq(ledgerEntries.orderId, order.id));
        expect(ledgerRows.map((r) => r.entryType).sort()).toEqual([
            "ORDER_PAYMENT",
            "ORDER_PAYMENT",
            "ORDER_REFUND",
        ]);
    });

    it("releases reservation cleanly without inventory movements when cancelling an UNFULFILLED order", async () => {
        const ctx = { vendorId, userId: testUserId };

        // Also verifies phone-based customer reuse (matches Adaeze from previous test)
        const order = await createOrder(
            ctx,
            createOrderSchema.parse({
                customer: { name: "Adaeze Repeat", phone: "08030001111" },
                items: [{ variantId: trackedVariantId, quantity: 3 }],
            }),
        );

        expect(order.stockState).toBe("RESERVED");

        const [reservedVariant] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, trackedVariantId));
        expect(reservedVariant.reservedQuantity).toBe(3);

        await cancelOrder(
            ctx,
            cancelOrderSchema.parse({
                orderId: order.id,
                cancelReason: "Buyer ghosted",
            }),
        );

        const [releasedVariant] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, trackedVariantId));
        expect(releasedVariant.stockQuantity).toBe(10);
        expect(releasedVariant.reservedQuantity).toBe(0);

        const movements = await db
            .select()
            .from(inventoryMovements)
            .where(eq(inventoryMovements.orderId, order.id));
        expect(movements).toHaveLength(0);
    });
});