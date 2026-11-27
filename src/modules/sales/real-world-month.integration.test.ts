import crypto from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { user } from "@/db/schema/auth";
import {
    auditLogs,
    bills,
    customers,
    deliveryZones,
    financialAccounts,
    inventoryMovements,
    ledgerEntries,
    orderItems,
    orders,
    productPriceTiers,
    products,
    productVariants,
    salesChannels,
    suppliers,
    vendors,
} from "@/db/schema";
import {
    adjustStock,
    bulkUpdateProducts,
    createProduct,
    restockBatch,
} from "@/modules/products/service";
import {
    adjustStockSchema,
    bulkUpdateProductsSchema,
    createProductSchema,
    restockBatchSchema,
} from "@/modules/products/validators";
import { getWorkspaceOverview } from "@/modules/workspace/queries";
import {
    assignDispatchAndQuote,
    batchUpdateFulfillmentStatus,
    cancelOrder,
    createOrder,
    editUnfulfilledOrder,
    recordOrderPayment,
    refundOrderPayment,
    updateFulfillmentStatus,
} from "./service";
import {
    assignDispatchAndQuoteSchema,
    batchUpdateFulfillmentStatusSchema,
    cancelOrderSchema,
    createOrderSchema,
    editUnfulfilledOrderSchema,
    recordOrderPaymentSchema,
    refundOrderPaymentSchema,
    updateFulfillmentStatusSchema,
} from "./validators";
import {
    confirmCustomerDelivery,
    createStorefrontOrder,
    releaseExpiredReservations,
    submitStorefrontPaymentProof,
} from "./storefront-service";
import {
    createStorefrontOrderSchema,
    submitPaymentProofSchema,
} from "./storefront-validators";
import { getOrderDetail, getOrderInsights, listOrders } from "./queries";
import { getCustomerDetail, listCustomers } from "./customer-queries";

const hasDb = Boolean(process.env.DATABASE_URL);

/**
 * Returns the exact start of the current calendar month in Africa/Lagos (UTC+1)
 * plus safe, monotonically increasing timestamps strictly inside [monthStart, now].
 */
function buildSimulationTimeline() {
    const now = new Date();
    const lagosParts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
    }).formatToParts(now);

    const year = lagosParts.find((p) => p.type === "year")!.value;
    const month = lagosParts.find((p) => p.type === "month")!.value;
    const currentMonthStart = new Date(`${year}-${month}-01T00:00:00+01:00`);

    // Strictly in the previous month (10 days before the 1st of this month)
    const priorMonthDate = new Date(
        currentMonthStart.getTime() - 10 * 24 * 60 * 60 * 1000,
    );

    // Safe spread inside the current month (works even if run on Day 1 of a month)
    const elapsedMs = Math.max(60_000, now.getTime() - currentMonthStart.getTime() - 30_000);
    const atFraction = (fraction: number) =>
        new Date(currentMonthStart.getTime() + Math.floor(elapsedMs * fraction));

    return {
        now,
        currentMonthStart,
        priorMonthDate,
        day1: atFraction(0.05),
        week1: atFraction(0.25),
        week2: atFraction(0.5),
        week3: atFraction(0.75),
        week4: atFraction(0.95),
    };
}

describe.skipIf(!hasDb)("30-day watertight Lagos vendor business simulation", () => {
    const testUserId = `sim-month-user-${crypto.randomUUID()}`;
    const slug = `lagos-sim-${crypto.randomUUID().slice(0, 8)}`;

    // Pre-existing money before the vendor started using the app
    const OPAY_OPENING_KOBO = 12_500_000; // ₦125,000
    const GTB_OPENING_KOBO = 35_000_000; // ₦350,000
    const CASH_OPENING_KOBO = 4_500_000; // ₦45,000
    const TOTAL_OPENING_KOBO =
        OPAY_OPENING_KOBO + GTB_OPENING_KOBO + CASH_OPENING_KOBO; // ₦520,000

    let vendorId = "";
    let opayAccId = "";
    let gtbAccId = "";
    let cashAccId = "";
    let whatsappChannelId = "";
    let instagramChannelId = "";

    // Independent shadow accounting trackers (exact kobo)
    const shadowAccountBalance = new Map<string, number>();
    let shadowMonthlyInKobo = 0;
    let shadowMonthlyOutKobo = 0;

    function trackCash(
        accountId: string,
        deltaKobo: number,
        isCurrentMonth = true,
    ) {
        shadowAccountBalance.set(
            accountId,
            (shadowAccountBalance.get(accountId) ?? 0) + deltaKobo,
        );
        if (isCurrentMonth) {
            if (deltaKobo > 0) shadowMonthlyInKobo += deltaKobo;
            if (deltaKobo < 0) shadowMonthlyOutKobo += Math.abs(deltaKobo);
        }
    }

    beforeAll(async () => {
        await db.insert(user).values({
            id: testUserId,
            name: "Sim Vendor Owner",
            email: `${slug}@vendordesk.test`,
            emailVerified: true,
        });

        const [vendor] = await db
            .insert(vendors)
            .values({
                createdByUserId: testUserId,
                businessName: "Lagos Glow Studio",
                slug,
                orderPrefix: "LGS",
                nextOrderSeq: 1001,
            })
            .returning();
        vendorId = vendor.id;

        // Messy realistic setup: accounts already have opening balances; NO delivery zones yet
        const [opay] = await db
            .insert(financialAccounts)
            .values({
                vendorId,
                name: "OPay Business",
                type: "BANK",
                bankName: "OPay",
                accountNumber: "8031112222",
                openingBalanceKobo: OPAY_OPENING_KOBO,
                isDefaultCheckout: true,
            })
            .returning();
        opayAccId = opay.id;

        const [gtb] = await db
            .insert(financialAccounts)
            .values({
                vendorId,
                name: "GTBank Corporate",
                type: "BANK",
                bankName: "GTBank",
                accountNumber: "0123456789",
                openingBalanceKobo: GTB_OPENING_KOBO,
                isDefaultCheckout: false,
            })
            .returning();
        gtbAccId = gtb.id;

        const [cash] = await db
            .insert(financialAccounts)
            .values({
                vendorId,
                name: "Shop Cash Drawer",
                type: "CASH",
                openingBalanceKobo: CASH_OPENING_KOBO,
                isDefaultCheckout: false,
            })
            .returning();
        cashAccId = cash.id;

        shadowAccountBalance.set(opayAccId, OPAY_OPENING_KOBO);
        shadowAccountBalance.set(gtbAccId, GTB_OPENING_KOBO);
        shadowAccountBalance.set(cashAccId, CASH_OPENING_KOBO);

        const [wa] = await db
            .insert(salesChannels)
            .values({ vendorId, name: "WhatsApp", slug: "whatsapp" })
            .returning();
        whatsappChannelId = wa.id;

        const [ig] = await db
            .insert(salesChannels)
            .values({ vendorId, name: "Instagram DM", slug: "instagram" })
            .returning();
        instagramChannelId = ig.id;
    });

    afterAll(async () => {
        if (!vendorId) return;
        await db.delete(auditLogs).where(eq(auditLogs.vendorId, vendorId));
        await db
            .delete(inventoryMovements)
            .where(eq(inventoryMovements.vendorId, vendorId));
        await db.delete(ledgerEntries).where(eq(ledgerEntries.vendorId, vendorId));
        await db.delete(bills).where(eq(bills.vendorId, vendorId));
        await db.delete(suppliers).where(eq(suppliers.vendorId, vendorId));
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
        await db.delete(salesChannels).where(eq(salesChannels.vendorId, vendorId));
        await db.delete(deliveryZones).where(eq(deliveryZones.vendorId, vendorId));
        await db
            .delete(financialAccounts)
            .where(eq(financialAccounts.vendorId, vendorId));
        await db.delete(vendors).where(eq(vendors.id, vendorId));
        await db.delete(user).where(eq(user.id, testUserId));
    });

    it(
        "reconciles every account balance, monthly cashflow, profit/COGS, customer receivable, stock unit, concurrency burst, and RBAC boundary",
        async () => {
            const timeline = buildSimulationTimeline();
            const productCtx = {
                vendorId,
                actorUserId: testUserId,
                role: "OWNER" as const,
            };
            const salesCtx = {
                vendorId,
                userId: testUserId,
            };

            // =========================================================================
            // PRIOR MONTH: PRE-EXISTING HISTORY (TESTS MONTH-BOUNDARY ISOLATION)
            // =========================================================================

            // 1. Lip Gloss — ₦4,500 retail, ₦4,000 bulk (10+)
            const glossRes = await createProduct(
                productCtx,
                createProductSchema.parse({
                    name: "Berry Drip Lip Gloss",
                    type: "PRODUCT",
                    status: "ACTIVE",
                    hasVariants: false,
                    defaultVariant: {
                        sellingPriceKobo: 450_000,
                        costPriceKobo: null,
                        trackStock: true,
                        allowBackorder: false,
                        openingStockQty: 0,
                        priceTiers: [
                            { minQty: 10, unitPriceKobo: 400_000, label: "Wholesale 10+" },
                        ],
                    },
                }),
            );
            const glossProductId = glossRes.product.id;
            const glossVariantId = glossRes.variants[0]!.id;

            // Prior-month restock: 22 units @ ₦2,000 (₦44k GTBank) + ₦4,400 waybill (Cash)
            // Landed cost = ₦48,400 / 22 = ₦2,200 (220_000 kobo)
            await restockBatch(
                productCtx,
                restockBatchSchema.parse({
                    stops: [
                        {
                            items: [
                                {
                                    variantId: glossVariantId,
                                    quantity: 22,
                                    costInputMode: "UNIT_COST",
                                    amountKobo: 200_000,
                                },
                            ],
                            fundingMode: "RECORD_PAYMENT",
                            payments: [{ accountId: gtbAccId, amountKobo: 4_400_000 }],
                            note: "Prior-month Trade Fair restock",
                        },
                    ],
                    waybill: {
                        amountKobo: 440_000,
                        paymentMode: "PAID_SEPARATELY",
                        accountId: cashAccId,
                    },
                    occurredAt: timeline.priorMonthDate,
                }),
            );
            trackCash(gtbAccId, -4_400_000, false); // prior month -> must NOT hit monthlyMoneyOutKobo
            trackCash(cashAccId, -440_000, false);

            // Prior-month part-paid order (2x Lip Gloss = ₦9,000; ₦5,000 paid last month, ₦4,000 still owed!)
            const priorMonthOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Sade PriorMonth", phone: "08010000001" },
                    salesChannelId: whatsappChannelId,
                    fulfillmentMode: "PICKUP",
                    fulfillmentStatus: "COMPLETED",
                    items: [{ variantId: glossVariantId, quantity: 2 }], // 900_000
                    orderedAt: timeline.priorMonthDate,
                    payments: [
                        {
                            accountId: opayAccId,
                            amountKobo: 500_000,
                            paymentMethod: "BANK_TRANSFER",
                        },
                    ],
                }),
            );
            trackCash(opayAccId, 500_000, false); // prior month -> must NOT hit monthlyMoneyInKobo

            // Remaining Lip Gloss entering Day 1 = 20 units @ 220_000 kobo WAC

            // =========================================================================
            // DAY 1: MORE CATALOG ITEMS (MIXED OWNED STOCK, SUPPLIER CREDIT, NULL COST)
            // =========================================================================

            const butterRes = await createProduct(
                productCtx,
                createProductSchema.parse({
                    name: "Whipped Shea Body Butter",
                    type: "PRODUCT",
                    status: "ACTIVE",
                    hasVariants: false,
                    defaultVariant: {
                        sellingPriceKobo: 800_000,
                        costPriceKobo: null,
                        trackStock: true,
                        allowBackorder: false,
                        openingStockQty: 0,
                    },
                }),
            );
            const butterVariantId = butterRes.variants[0]!.id;

            // Day 1 restock: 30 units @ ₦4,500 = ₦135,000 (₦100k paid GTBank, ₦35k owed to Balogun Wholesale)
            await restockBatch(
                productCtx,
                restockBatchSchema.parse({
                    stops: [
                        {
                            items: [
                                {
                                    variantId: butterVariantId,
                                    quantity: 30,
                                    costInputMode: "UNIT_COST",
                                    amountKobo: 450_000,
                                },
                            ],
                            fundingMode: "RECORD_PAYMENT",
                            payments: [{ accountId: gtbAccId, amountKobo: 10_000_000 }],
                            newSupplierName: "Balogun Wholesale",
                            note: "Part-paid Day 1 restock",
                        },
                    ],
                    waybill: { amountKobo: 0, paymentMode: "ALREADY_OWNED" },
                    occurredAt: timeline.day1,
                }),
            );
            trackCash(gtbAccId, -10_000_000, true);

            // Limited drop item: 9 units already owned on shelf (no cash debit)
            const dropRes = await createProduct(
                productCtx,
                createProductSchema.parse({
                    name: "Oud Royale Perfume Oil (Limited)",
                    type: "PRODUCT",
                    status: "ACTIVE",
                    hasVariants: false,
                    defaultVariant: {
                        sellingPriceKobo: 1_200_000,
                        costPriceKobo: 600_000,
                        trackStock: true,
                        allowBackorder: false,
                        openingStockQty: 9,
                    },
                }),
            );
            const dropVariantId = dropRes.variants[0]!.id;

            // Uncosted Gift Box: deliberately NULL costPriceKobo
            const uncostedRes = await createProduct(
                productCtx,
                createProductSchema.parse({
                    name: "Custom Gift Box Packaging",
                    type: "PRODUCT",
                    status: "ACTIVE",
                    hasVariants: false,
                    defaultVariant: {
                        sellingPriceKobo: 300_000,
                        costPriceKobo: null,
                        trackStock: true,
                        allowBackorder: true,
                        openingStockQty: 50,
                    },
                }),
            );
            const uncostedVariantId = uncostedRes.variants[0]!.id;

            // =========================================================================
            // WEEK 1 (ZERO DELIVERY ZONES YET): COMMITMENT-FEE POD + GATE REJECTION
            // =========================================================================

            // Case 1A: Ad-hoc delivery fee (no delivery zone set up yet), commitment fee upfront
            const tundeOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Tunde Bakare", phone: "08031001001" },
                    salesChannelId: whatsappChannelId,
                    fulfillmentMode: "PAY_RIDER_DIRECTLY",
                    fulfillmentStatus: "UNFULFILLED",
                    items: [{ variantId: butterVariantId, quantity: 2 }], // 1_600_000
                    deliveryFeeKobo: 300_000, // ad-hoc fee before zones exist
                    deliveryAddress: "12 Admiralty Rd, Lekki",
                    orderedAt: timeline.week1,
                    payments: [
                        {
                            accountId: opayAccId,
                            amountKobo: 300_000,
                            paymentMethod: "BANK_TRANSFER",
                            note: "Delivery commitment fee",
                        },
                    ],
                }),
            );
            trackCash(opayAccId, 300_000, true);

            await assignDispatchAndQuote(
                salesCtx,
                assignDispatchAndQuoteSchema.parse({
                    orderId: tundeOrder.id,
                    riderName: "Musa",
                    riderPhone: "08090001111",
                    feeCollection: "UNCHANGED",
                    markDispatched: true,
                    vendorPaidRider: {
                        accountId: opayAccId,
                        amountKobo: 300_000,
                        paymentMethod: "BANK_TRANSFER",
                    },
                }),
            );
            trackCash(opayAccId, -300_000, true);

            await recordOrderPayment(
                salesCtx,
                recordOrderPaymentSchema.parse({
                    orderId: tundeOrder.id,
                    accountId: opayAccId,
                    amountKobo: 1_600_000,
                    paymentMethod: "BANK_TRANSFER",
                    occurredAt: timeline.week1,
                    note: "Balance at gate",
                }),
            );
            trackCash(opayAccId, 1_600_000, true);

            const tundeDone = await updateFulfillmentStatus(
                salesCtx,
                updateFulfillmentStatusSchema.parse({
                    orderId: tundeOrder.id,
                    fulfillmentStatus: "COMPLETED",
                }),
            );
            expect(tundeDone.fulfillmentStatus).toBe("COMPLETED");

            // State guard check: editing a COMPLETED order must be rejected
            await expect(
                editUnfulfilledOrder(
                    salesCtx,
                    editUnfulfilledOrderSchema.parse({
                        orderId: tundeDone.id,
                        deliveryFeeKobo: 500_000,
                    }),
                ),
            ).rejects.toThrow(/pending \(unfulfilled\)/i);

            await expect(
                assignDispatchAndQuote(
                    salesCtx,
                    assignDispatchAndQuoteSchema.parse({
                        orderId: tundeDone.id,
                        riderName: "Another Rider",
                        feeCollection: "UNCHANGED",
                        markDispatched: false,
                    }),
                ),
            ).rejects.toThrow(/completed orders cannot be modified/i);

            await expect(
                cancelOrder(
                    salesCtx,
                    cancelOrderSchema.parse({
                        orderId: tundeDone.id,
                        cancelReason: "Should be blocked",
                        refund: null,
                    }),
                ),
            ).rejects.toThrow(/completed orders cannot be cancelled/i);

            // Case 1B: Gate rejection — buyer forfeits ₦3,000 commitment fee, rider returns item
            const bolaOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Bola Adeyemi", phone: "08031001002" },
                    salesChannelId: instagramChannelId,
                    fulfillmentMode: "PAY_RIDER_DIRECTLY",
                    fulfillmentStatus: "UNFULFILLED",
                    items: [{ variantId: butterVariantId, quantity: 1 }], // 800_000
                    deliveryFeeKobo: 300_000,
                    deliveryAddress: "Surulere",
                    orderedAt: timeline.week1,
                    payments: [
                        {
                            accountId: opayAccId,
                            amountKobo: 300_000,
                            paymentMethod: "BANK_TRANSFER",
                            note: "Commitment fee",
                        },
                    ],
                }),
            );
            trackCash(opayAccId, 300_000, true);

            await assignDispatchAndQuote(
                salesCtx,
                assignDispatchAndQuoteSchema.parse({
                    orderId: bolaOrder.id,
                    riderName: "Musa",
                    riderPhone: "08090001111",
                    feeCollection: "UNCHANGED",
                    markDispatched: true,
                    vendorPaidRider: {
                        accountId: opayAccId,
                        amountKobo: 300_000,
                        paymentMethod: "BANK_TRANSFER",
                    },
                }),
            );
            trackCash(opayAccId, -300_000, true);

            await cancelOrder(
                salesCtx,
                cancelOrderSchema.parse({
                    orderId: bolaOrder.id,
                    cancelReason: "Buyer rejected package at gate; commitment fee forfeited",
                    refund: null,
                }),
            );

            // Case 1C: Storefront order BEFORE any delivery zones exist (PAY_RIDER_DIRECTLY)
            const earlyStorefrontOrder = await createStorefrontOrder(
                createStorefrontOrderSchema.parse({
                    slug,
                    customerName: "Zainab Lawal",
                    customerPhone: "08064419021",
                    fulfillmentMode: "PAY_RIDER_DIRECTLY",
                    deliveryAddress: "14 Admiralty Way, Lekki",
                    items: [{ variantId: glossVariantId, quantity: 1 }], // 450_000
                }),
            );
            await recordOrderPayment(
                salesCtx,
                recordOrderPaymentSchema.parse({
                    orderId: earlyStorefrontOrder.id,
                    accountId: opayAccId,
                    amountKobo: 450_000,
                    paymentMethod: "BANK_TRANSFER",
                    occurredAt: timeline.week1,
                }),
            );
            trackCash(opayAccId, 450_000, true);
            await updateFulfillmentStatus(
                salesCtx,
                updateFulfillmentStatusSchema.parse({
                    orderId: earlyStorefrontOrder.id,
                    fulfillmentStatus: "COMPLETED",
                }),
            );

            // =========================================================================
            // WEEK 2: VENDOR ADDS DELIVERY ZONES + REPEAT BUYER USSD + FAKE PROOF TRAP
            // =========================================================================
            const [lekkiZone] = await db
                .insert(deliveryZones)
                .values({ vendorId, name: "Lekki Phase 1", feeKobo: 350_000 })
                .returning();
            const [yabaZone] = await db
                .insert(deliveryZones)
                .values({ vendorId, name: "Yaba / Mainland", feeKobo: 250_000 })
                .returning();

            // Zainab's 2nd order (makes her a Repeat Buyer): 2x Lip Gloss + Lekki fixed zone
            const zainabOrder2 = await createStorefrontOrder(
                createStorefrontOrderSchema.parse({
                    slug,
                    customerName: "Zainab Lawal",
                    customerPhone: "0806 441 9021", // different spacing -> must deduplicate to same customer!
                    fulfillmentMode: "FIXED_ZONE",
                    deliveryZoneId: lekkiZone.id,
                    deliveryAddress: "14 Admiralty Way, Lekki",
                    items: [{ variantId: glossVariantId, quantity: 2 }], // 900k + 350k = 1_250_000
                }),
            );
            expect(zainabOrder2.totalKobo).toBe(1_250_000);

            await submitStorefrontPaymentProof(
                submitPaymentProofSchema.parse({
                    slug,
                    trackingToken: zainabOrder2.trackingToken,
                    proofMode: "USSD_OR_THIRD_PARTY",
                    senderName: "Chinedu Okafor",
                    senderBank: "GTBank",
                }),
            );

            // Fake transfer alert scammer
            const fakeAlertOrder = await createStorefrontOrder(
                createStorefrontOrderSchema.parse({
                    slug,
                    customerName: "Desmond Scammer",
                    customerPhone: "08099990001",
                    fulfillmentMode: "PAY_RIDER_DIRECTLY",
                    deliveryAddress: "Ikeja",
                    items: [{ variantId: glossVariantId, quantity: 3 }],
                }),
            );
            await submitStorefrontPaymentProof(
                submitPaymentProofSchema.parse({
                    slug,
                    trackingToken: fakeAlertOrder.trackingToken,
                    proofMode: "USSD_OR_THIRD_PARTY",
                    senderName: "Desmond FakeAlert",
                    senderBank: "OPay",
                }),
            );
            expect(await releaseExpiredReservations(vendorId)).toBe(0);

            // Confirm Zainab's split transfer (GTBank + OPay)
            await recordOrderPayment(
                salesCtx,
                recordOrderPaymentSchema.parse({
                    orderId: zainabOrder2.id,
                    accountId: gtbAccId,
                    amountKobo: 750_000,
                    paymentMethod: "BANK_TRANSFER",
                    occurredAt: timeline.week2,
                    reference: "USSD-CHINEDU",
                }),
            );
            trackCash(gtbAccId, 750_000, true);

            await recordOrderPayment(
                salesCtx,
                recordOrderPaymentSchema.parse({
                    orderId: zainabOrder2.id,
                    accountId: opayAccId,
                    amountKobo: 500_000,
                    paymentMethod: "BANK_TRANSFER",
                    occurredAt: timeline.week2,
                    reference: "OPAY-ZAINAB",
                }),
            );
            trackCash(opayAccId, 500_000, true);

            await assignDispatchAndQuote(
                salesCtx,
                assignDispatchAndQuoteSchema.parse({
                    orderId: zainabOrder2.id,
                    riderName: "Ibrahim",
                    riderPhone: "08055551234",
                    feeCollection: "BUYER_PAYS_RIDER",
                    deliveryFeeKobo: 250_000, // informational only
                    markDispatched: true,
                }),
            );
            await confirmCustomerDelivery(slug, zainabOrder2.trackingToken);

            // Cancel fake alert order
            await cancelOrder(
                salesCtx,
                cancelOrderSchema.parse({
                    orderId: fakeAlertOrder.id,
                    cancelReason: "Unverified / fake transfer alert after 24 hours",
                    refund: null,
                }),
            );

            // =========================================================================
            // WEEK 2 (DAY 14): MID-MONTH INFLATION RESTOCK SHOCK + WAC SHIFT
            // =========================================================================
            // Lip Gloss currently has 17 units @ 220_000 kobo.
            // Restock 23 units @ ₦3,000 (6_900_000 GTBank) + ₦6,900 waybill (690_000 Cash)
            // New WAC = (17 * 220_000 + 23 * 330_000) / 40 = 283_250 kobo
            await restockBatch(
                productCtx,
                restockBatchSchema.parse({
                    stops: [
                        {
                            items: [
                                {
                                    variantId: glossVariantId,
                                    quantity: 23,
                                    costInputMode: "UNIT_COST",
                                    amountKobo: 300_000,
                                },
                            ],
                            fundingMode: "RECORD_PAYMENT",
                            payments: [{ accountId: gtbAccId, amountKobo: 6_900_000 }],
                            note: "Mid-month supplier price hike",
                        },
                    ],
                    waybill: {
                        amountKobo: 690_000,
                        paymentMode: "PAID_SEPARATELY",
                        accountId: cashAccId,
                    },
                    occurredAt: timeline.week2,
                }),
            );
            trackCash(gtbAccId, -6_900_000, true);
            trackCash(cashAccId, -690_000, true);

            // Kemi buys 4x Lip Gloss BEFORE price hike + ₦1,000 order discount (profit + discount test)
            // Subtotal = 1_800_000, Discount = 100_000, Total = 1_700_000
            // COGS = 4 * 283_250 = 1_133_000 -> Expected Profit = 1_800_000 - 1_133_000 - 100_000 = 567_000
            const kemiOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Kemi Ojo", phone: "08021113333" },
                    salesChannelId: instagramChannelId,
                    fulfillmentMode: "PICKUP",
                    fulfillmentStatus: "COMPLETED",
                    items: [{ variantId: glossVariantId, quantity: 4 }],
                    discountKobo: 100_000,
                    orderedAt: timeline.week2,
                    payments: [
                        {
                            accountId: cashAccId,
                            amountKobo: 1_700_000,
                            paymentMethod: "CASH",
                        },
                    ],
                }),
            );
            trackCash(cashAccId, 1_700_000, true);

            // Bulk +10% retail price increase on Lip Gloss (450k -> 495k; 10+ tier 400k -> 440k)
            await bulkUpdateProducts(
                productCtx,
                bulkUpdateProductsSchema.parse({
                    operation: "ADJUST_PRICE",
                    productIds: [glossProductId],
                    mode: "PERCENT",
                    delta: 10,
                }),
            );

            // =========================================================================
            // WEEK 3: BULK ORDER EDIT + MIXED NULL-COST ORDER + PARTIAL REFUND + DAMAGE
            // =========================================================================
            const ngoziOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Ngozi Eze (Aso-Ebi)", phone: "08035557777" },
                    salesChannelId: whatsappChannelId,
                    fulfillmentMode: "FIXED_ZONE",
                    fulfillmentStatus: "UNFULFILLED",
                    items: [{ variantId: glossVariantId, quantity: 10 }], // 4_400_000
                    deliveryFeeKobo: yabaZone.feeKobo ?? 250_000,
                    deliveryZoneName: yabaZone.name,
                    deliveryAddress: "Yaba",
                    orderedAt: timeline.week3,
                    payments: [
                        {
                            accountId: opayAccId,
                            amountKobo: 2_325_000,
                            paymentMethod: "BANK_TRANSFER",
                        },
                    ],
                }),
            );
            trackCash(opayAccId, 2_325_000, true);

            // Edit unfulfilled order: 12x Lip Gloss (@ 440k = 5_280k) + 2x Uncosted Gift Boxes (600k) + Lekki (350k) = 6_230k
            await editUnfulfilledOrder(
                salesCtx,
                editUnfulfilledOrderSchema.parse({
                    orderId: ngoziOrder.id,
                    items: [
                        { variantId: glossVariantId, quantity: 12 },
                        { variantId: uncostedVariantId, quantity: 2 },
                    ],
                    deliveryFeeKobo: lekkiZone.feeKobo ?? 350_000,
                    deliveryZoneName: lekkiZone.name,
                    deliveryAddress: "Ikate, Lekki",
                }),
            );

            // FCCPC faulty item partial refund: Amaka buys 3x Body Butter (₦24,000), 1 leaks -> ₦8,000 refund
            const amakaOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Amaka Nwosu", phone: "08082224444" },
                    salesChannelId: whatsappChannelId,
                    fulfillmentMode: "PICKUP",
                    fulfillmentStatus: "COMPLETED",
                    items: [{ variantId: butterVariantId, quantity: 3 }], // 2_400_000
                    orderedAt: timeline.week3,
                    payments: [
                        {
                            accountId: gtbAccId,
                            amountKobo: 2_400_000,
                            paymentMethod: "BANK_TRANSFER",
                        },
                    ],
                }),
            );
            trackCash(gtbAccId, 2_400_000, true);

            await refundOrderPayment(
                salesCtx,
                refundOrderPaymentSchema.parse({
                    orderId: amakaOrder.id,
                    accountId: gtbAccId,
                    amountKobo: 800_000,
                    paymentMethod: "BANK_TRANSFER",
                    occurredAt: timeline.week3,
                    note: "Partial refund for 1 leaked bottle",
                }),
            );
            trackCash(gtbAccId, -800_000, true);

            // Shelf breakage during packing (-1 Body Butter)
            await adjustStock(
                productCtx,
                adjustStockSchema.parse({
                    variantId: butterVariantId,
                    mode: "DELTA",
                    quantity: -1,
                    reason: "DAMAGE",
                    note: "Jar dropped during packing",
                }),
            );

            // =========================================================================
            // WEEK 4: CONCURRENCY DROP + GHOST EXPIRY + 4G RETRY STORM + BATCH DISPATCH
            // =========================================================================

            // 25 concurrent buyers for 9 units of Perfume Oil (2 units each -> max 4 succeed)
            const dropAttempts = await Promise.allSettled(
                Array.from({ length: 25 }, (_, i) =>
                    createStorefrontOrder(
                        createStorefrontOrderSchema.parse({
                            slug,
                            customerName: `Drop Buyer ${i + 1}`,
                            customerPhone: `0807000${String(i + 1000)}`,
                            fulfillmentMode: "PAY_RIDER_DIRECTLY",
                            deliveryAddress: `Victoria Island Plot ${i + 1}`,
                            items: [{ variantId: dropVariantId, quantity: 2 }],
                        }),
                    ),
                ),
            );
            expect(dropAttempts.filter((r) => r.status === "fulfilled").length).toBe(4);
            expect(dropAttempts.filter((r) => r.status === "rejected").length).toBe(21);

            // 6 Ghost storefront holds -> expire cleanly
            const ghostOrders = await Promise.all(
                Array.from({ length: 6 }, (_, i) =>
                    createStorefrontOrder(
                        createStorefrontOrderSchema.parse({
                            slug,
                            customerName: `Ghost Buyer ${i + 1}`,
                            customerPhone: `0809111${String(i + 1000)}`,
                            fulfillmentMode: "PAY_RIDER_DIRECTLY",
                            deliveryAddress: "Ajah",
                            items: [{ variantId: glossVariantId, quantity: 1 }],
                        }),
                    ),
                ),
            );
            for (const ghost of ghostOrders) {
                await db
                    .update(orders)
                    .set({ reservationExpiresAt: new Date(Date.now() - 120_000) })
                    .where(eq(orders.id, ghost.id));
            }
            expect(await releaseExpiredReservations(vendorId)).toBe(6);

            // 10 concurrent payment retries on flaky 4G
            const retryOrder = await createOrder(
                salesCtx,
                createOrderSchema.parse({
                    customer: { name: "Femi Retry", phone: "08034445555" },
                    salesChannelId: whatsappChannelId,
                    fulfillmentMode: "PICKUP",
                    fulfillmentStatus: "UNFULFILLED",
                    items: [{ variantId: glossVariantId, quantity: 1 }], // 495_000
                    orderedAt: timeline.week4,
                    payments: [],
                }),
            );
            const retryAttempts = await Promise.allSettled(
                Array.from({ length: 10 }, () =>
                    recordOrderPayment(
                        salesCtx,
                        recordOrderPaymentSchema.parse({
                            orderId: retryOrder.id,
                            accountId: opayAccId,
                            amountKobo: 495_000,
                            paymentMethod: "BANK_TRANSFER",
                            occurredAt: timeline.week4,
                        }),
                    ),
                ),
            );
            expect(retryAttempts.filter((r) => r.status === "fulfilled").length).toBe(1);
            expect(retryAttempts.filter((r) => r.status === "rejected").length).toBe(9);
            trackCash(opayAccId, 495_000, true);

            // 12 regular orders + batch dispatch of 8
            const batchOrderIds: string[] = [];
            for (let i = 0; i < 12; i++) {
                const isPaid = i % 3 !== 0; // 8 paid, 4 unpaid
                const unitPrice = i % 2 === 0 ? 495_000 : 800_000;
                const targetVariant = i % 2 === 0 ? glossVariantId : butterVariantId;
                const acc = i % 2 === 0 ? opayAccId : gtbAccId;

                const ord = await createOrder(
                    salesCtx,
                    createOrderSchema.parse({
                        customer: {
                            name: `Regular Customer ${i + 1}`,
                            phone: `0812000${String(1000 + i)}`,
                        },
                        salesChannelId: i % 2 === 0 ? whatsappChannelId : instagramChannelId,
                        fulfillmentMode: "FIXED_ZONE",
                        fulfillmentStatus: "UNFULFILLED",
                        items: [{ variantId: targetVariant, quantity: 1 }],
                        deliveryFeeKobo: 250_000,
                        deliveryZoneName: yabaZone.name,
                        deliveryAddress: `Street ${i + 1}, Yaba`,
                        orderedAt: timeline.week4,
                        payments: isPaid
                            ? [
                                {
                                    accountId: acc,
                                    amountKobo: unitPrice + 250_000,
                                    paymentMethod: "BANK_TRANSFER",
                                },
                            ]
                            : [],
                    }),
                );
                if (isPaid) trackCash(acc, unitPrice + 250_000, true);
                if (i < 8) batchOrderIds.push(ord.id);
            }

            const batchRes = await batchUpdateFulfillmentStatus(
                salesCtx,
                batchUpdateFulfillmentStatusSchema.parse({
                    orderIds: batchOrderIds,
                    fulfillmentStatus: "DISPATCHED",
                    riderName: "Batch Rider Emeka",
                    riderPhone: "08037778888",
                }),
            );
            expect(batchRes.updatedCount).toBe(8);

            // =========================================================================
            // DAY 30: EXHAUSTIVE CROSS-MODULE & ACCOUNTING AUDIT
            // =========================================================================
            const ownerQueryCtx = { vendorId, role: "OWNER" as const };
            const staffQueryCtx = { vendorId, role: "STAFF" as const };

            const [
                allLedger,
                allOrdersDb,
                allVariants,
                allMovements,
                allReservedItems,
                overviewOwner,
                overviewStaff,
                ordersAllTimeOwner,
                ordersThisMonthOwner,
                ordersStaff,
                insightsThisMonthOwner,
                insightsAllTimeOwner,
                insightsStaff,
                customersOwner,
                customersStaff,
                kemiDetailOwner,
                ngoziDetailOwner,
                zainab2DetailOwner,
                priorDetailOwner,
                amakaDetailOwner,
                bolaDetailOwner,
                kemiDetailStaff,
            ] = await Promise.all([
                db.select().from(ledgerEntries).where(eq(ledgerEntries.vendorId, vendorId)),
                db.select().from(orders).where(eq(orders.vendorId, vendorId)),
                db.select().from(productVariants).where(eq(productVariants.vendorId, vendorId)),
                db
                    .select()
                    .from(inventoryMovements)
                    .where(eq(inventoryMovements.vendorId, vendorId)),
                db
                    .select({ variantId: orderItems.variantId, quantity: orderItems.quantity })
                    .from(orderItems)
                    .innerJoin(orders, eq(orders.id, orderItems.orderId))
                    .where(and(eq(orders.vendorId, vendorId), eq(orders.stockState, "RESERVED"))),
                getWorkspaceOverview(vendorId, "OWNER"),
                getWorkspaceOverview(vendorId, "STAFF"),
                listOrders(ownerQueryCtx, { limit: 200 }),
                listOrders(ownerQueryCtx, { from: timeline.currentMonthStart, limit: 200 }),
                listOrders(staffQueryCtx, { limit: 200 }),
                getOrderInsights(ownerQueryCtx, { from: timeline.currentMonthStart }),
                getOrderInsights(ownerQueryCtx, {}),
                getOrderInsights(staffQueryCtx, { from: timeline.currentMonthStart }),
                listCustomers(ownerQueryCtx, { limit: 200 }),
                listCustomers(staffQueryCtx, { limit: 200 }),
                getOrderDetail(ownerQueryCtx, kemiOrder.id),
                getOrderDetail(ownerQueryCtx, ngoziOrder.id),
                getOrderDetail(ownerQueryCtx, zainabOrder2.id),
                getOrderDetail(ownerQueryCtx, priorMonthOrder.id),
                getOrderDetail(ownerQueryCtx, amakaOrder.id),
                getOrderDetail(ownerQueryCtx, bolaOrder.id),
                getOrderDetail(staffQueryCtx, kemiOrder.id),
            ]);

            // --- 1. Bank & Cash Balances (Opening Balance + Every Ledger Entry) ---
            const dbAccountBalances = new Map<string, number>([
                [opayAccId, OPAY_OPENING_KOBO],
                [gtbAccId, GTB_OPENING_KOBO],
                [cashAccId, CASH_OPENING_KOBO],
            ]);
            for (const entry of allLedger) {
                const signed =
                    entry.direction === "IN" ? entry.amountKobo : -entry.amountKobo;
                dbAccountBalances.set(
                    entry.accountId,
                    (dbAccountBalances.get(entry.accountId) ?? 0) + signed,
                );
            }

            for (const accId of [opayAccId, gtbAccId, cashAccId]) {
                expect(dbAccountBalances.get(accId)).toBe(shadowAccountBalance.get(accId));
            }

            const expectedTotalBalanceKobo =
                (shadowAccountBalance.get(opayAccId) ?? 0) +
                (shadowAccountBalance.get(gtbAccId) ?? 0) +
                (shadowAccountBalance.get(cashAccId) ?? 0);

            expect(overviewOwner.totalBalanceKobo).toBe(expectedTotalBalanceKobo);
            expect(overviewOwner.totalBalanceKobo).not.toBe(
                expectedTotalBalanceKobo - TOTAL_OPENING_KOBO,
            );

            // --- 2. Current-Month Cashflow Boundary (Opening & Prior-Month Excluded!) ---
            expect(overviewOwner.monthlyMoneyInKobo).toBe(shadowMonthlyInKobo);
            expect(overviewOwner.monthlyMoneyOutKobo).toBe(shadowMonthlyOutKobo);
            expect(overviewOwner.youOweKobo).toBe(3_500_000); // Balogun Wholesale unpaid balance

            // --- 3. Cross-Module Receivables & Sales Parity (Dashboard == Orders == Insights == Customers) ---
            const validAllTimeOrders = allOrdersDb.filter(
                (o) => o.fulfillmentStatus !== "CANCELLED",
            );
            const validThisMonthOrders = validAllTimeOrders.filter(
                (o) => o.orderedAt >= timeline.currentMonthStart,
            );

            const expectedAllTimeReceivables = validAllTimeOrders.reduce(
                (sum, o) => sum + Math.max(0, o.totalKobo - o.amountPaidKobo),
                0,
            );
            const expectedAllTimeSales = validAllTimeOrders.reduce(
                (sum, o) => sum + o.totalKobo,
                0,
            );
            const expectedThisMonthSales = validThisMonthOrders.reduce(
                (sum, o) => sum + o.totalKobo,
                0,
            );
            const expectedThisMonthReceivables = validThisMonthOrders.reduce(
                (sum, o) => sum + Math.max(0, o.totalKobo - o.amountPaidKobo),
                0,
            );

            // Prior-month order must be excluded from current-month filtered list & insights
            expect(ordersThisMonthOwner.filteredCount).toBe(allOrdersDb.length - 1);
            expect(insightsThisMonthOwner!.summary.validOrderCount).toBe(
                validThisMonthOrders.length,
            );
            expect(insightsThisMonthOwner!.summary.totalSalesKobo).toBe(
                expectedThisMonthSales,
            );
            expect(insightsThisMonthOwner!.summary.outstandingKobo).toBe(
                expectedThisMonthReceivables,
            );
            expect(insightsThisMonthOwner!.summary.totalRefundedKobo).toBe(800_000); // Amaka partial refund

            // All-time parity across ALL 4 modules:
            expect(overviewOwner.customersOweKobo).toBe(expectedAllTimeReceivables);
            expect(ordersAllTimeOwner.summary.outstandingKobo).toBe(
                expectedAllTimeReceivables,
            );
            expect(insightsAllTimeOwner!.summary.outstandingKobo).toBe(
                expectedAllTimeReceivables,
            );
            expect(customersOwner.summary.totalOutstandingKobo).toBe(
                expectedAllTimeReceivables,
            );

            const sumIndividualCustomerBalances = customersOwner.customers.reduce(
                (sum, c) => sum + c.outstandingKobo,
                0,
            );
            expect(sumIndividualCustomerBalances).toBe(expectedAllTimeReceivables);

            expect(ordersAllTimeOwner.summary.totalSalesKobo).toBe(expectedAllTimeSales);
            expect(insightsAllTimeOwner!.summary.totalSalesKobo).toBe(
                expectedAllTimeSales,
            );

            // --- 4. Customer Deduplication & Repeat Buyer Accuracy ---
            const zainabRow = customersOwner.customers.find(
                (c) => c.phone === "08064419021",
            );
            expect(zainabRow).toBeDefined();
            expect(zainabRow!.orderCount).toBe(2); // early storefront + fixed-zone storefront
            expect(zainabRow!.lifetimeSpendKobo).toBe(450_000 + 1_250_000);
            expect(customersOwner.summary.repeatBuyersCount).toBe(1);

            const zainabDetail = await getCustomerDetail(ownerQueryCtx, zainabRow!.id);
            expect(zainabDetail!.stats.orderCount).toBe(2);
            expect(zainabDetail!.stats.lifetimeSpendKobo).toBe(1_700_000);
            expect(zainabDetail!.stats.outstandingKobo).toBe(0);

            // --- 5. Honest Profit & Historical WAC Audit ---
            // Prior-month order: 2x Lip Gloss @ 450k (cost 220k) -> profit = 900k - 440k = 460k
            expect(priorDetailOwner!.profitSummary!.estimatedProfitKobo).toBe(460_000);
            expect(priorDetailOwner!.profitSummary!.missingCostItemCount).toBe(0);

            // Zainab Order 2 (pre-inflation): 2x Lip Gloss @ 450k (cost 220k; delivery fee excluded from product profit) -> profit = 460k
            expect(zainab2DetailOwner!.profitSummary!.estimatedProfitKobo).toBe(460_000);

            // Kemi (post-inflation + ₦1,000 order discount): 4x @ 450k (cost 283,250) - 100k discount = 567_000
            expect(kemiDetailOwner!.profitSummary!.estimatedProfitKobo).toBe(567_000);
            expect(kemiDetailOwner!.profitSummary!.totalCogsKobo).toBe(1_133_000);

            // Ngozi (mixed costed + null-cost Gift Box): must report missingCostItemCount = 1 and profit ONLY on costed Lip Gloss
            // 12x Lip Gloss @ 440k = 5_280_000; COGS = 12 * 283_250 = 3_399_000 -> costed profit = 1_881_000
            expect(ngoziDetailOwner!.profitSummary!.missingCostItemCount).toBe(1);
            expect(ngoziDetailOwner!.profitSummary!.estimatedProfitKobo).toBe(1_881_000);

            // Amaka (3x Body Butter @ 800k = 2_400k, COGS = 1_350k, partial refund = 800k) -> profit = 250_000
            expect(amakaDetailOwner!.profitSummary!.estimatedProfitKobo).toBe(250_000);
            expect(amakaDetailOwner!.profitSummary!.totalCogsKobo).toBe(1_350_000);

            // Bola (CANCELLED gate rejection) -> no product profit
            expect(bolaDetailOwner!.profitSummary!.estimatedProfitKobo).toBeNull();
            expect(bolaDetailOwner!.profitSummary!.totalCogsKobo).toBeNull();


            // --- 6. Stock & Reservation Conservation ---
            for (const variant of allVariants) {
                const movementSum = allMovements
                    .filter((m) => m.variantId === variant.id)
                    .reduce((sum, m) => sum + m.changeQty, 0);
                expect(variant.stockQuantity).toBe(movementSum);

                const expectedReserved = allReservedItems
                    .filter((i) => i.variantId === variant.id)
                    .reduce((sum, i) => sum + i.quantity, 0);
                expect(variant.reservedQuantity).toBe(expectedReserved);

                if (!variant.allowBackorder) {
                    expect(variant.stockQuantity - variant.reservedQuantity).toBeGreaterThanOrEqual(
                        0,
                    );
                }
            }

            // --- 7. STAFF Role Redaction Across Every Module ---
            expect(overviewStaff.canViewFinancials).toBe(false);
            expect(ordersStaff.summary.outstandingKobo).toBeNull();
            expect(ordersStaff.summary.totalSalesKobo).toBeNull();
            expect(insightsStaff).toBeNull();
            expect(customersStaff.summary.totalOutstandingKobo).toBeNull();
            expect(customersStaff.customers.every((c) => c.lifetimeSpendKobo === null)).toBe(
                true,
            );
            expect(kemiDetailStaff!.profitSummary).toBeNull();
            expect(kemiDetailStaff!.items.every((i) => i.unitCostKobo === null)).toBe(
                true,
            );
        },
        240_000,
    );
});