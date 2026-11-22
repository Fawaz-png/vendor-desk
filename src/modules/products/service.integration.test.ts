import crypto from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
    auditLogs,
    bills,
    categories,
    financialAccounts,
    inventoryMovements,
    ledgerEntries,
    productPriceTiers,
    products,
    productVariants,
    suppliers,
    user,
    vendorMembers,
    vendors,
} from "@/db/schema";
import {
    getInventorySummary,
    getProductDetail,
    listProducts,
} from "./queries";
import {
    adjustStock,
    batchAdjustStock,
    bulkUpdateProducts,
    correctAverageCost,
    createProduct,
    duplicateProduct,
    ProductServiceError,
    restockBatch,
    restockVariant,
    reverseRestock,
    updateProduct,
    updateVariant,
    type ProductActorContext,
} from "./service";

type TestWorkspace = {
    ownerUserId: string;
    staffUserId: string;
    vendorId: string;
    accountId: string;
    ownerCtx: ProductActorContext;
    staffCtx: ProductActorContext;
};

async function createTestWorkspace(tag: string): Promise<TestWorkspace> {
    const suffix = crypto.randomBytes(4).toString("hex");
    const ownerUserId = `test-owner-${tag}-${suffix}`;
    const staffUserId = `test-staff-${tag}-${suffix}`;

    await db.insert(user).values([
        {
            id: ownerUserId,
            name: `Test Owner ${tag}`,
            email: `${ownerUserId}@vendordesk.test`,
        },
        {
            id: staffUserId,
            name: `Test Staff ${tag}`,
            email: `${staffUserId}@vendordesk.test`,
        },
    ]);

    const [vendor] = await db
        .insert(vendors)
        .values({
            createdByUserId: ownerUserId,
            businessName: `Test Biz ${tag} ${suffix}`,
            slug: `test-biz-${tag}-${suffix}`,
        })
        .returning();

    await db.insert(vendorMembers).values([
        { vendorId: vendor!.id, userId: ownerUserId, role: "OWNER" },
        { vendorId: vendor!.id, userId: staffUserId, role: "STAFF" },
    ]);

    const [account] = await db
        .insert(financialAccounts)
        .values({
            vendorId: vendor!.id,
            name: "GTBank Main",
            type: "BANK",
            bankName: "GTBank",
            openingBalanceKobo: 50_000_000,
        })
        .returning();

    return {
        ownerUserId,
        staffUserId,
        vendorId: vendor!.id,
        accountId: account!.id,
        ownerCtx: {
            vendorId: vendor!.id,
            actorUserId: ownerUserId,
            role: "OWNER",
        },
        staffCtx: {
            vendorId: vendor!.id,
            actorUserId: staffUserId,
            role: "STAFF",
        },
    };
}

/**
 * Deletes a test workspace strictly bottom-up to satisfy ON DELETE RESTRICT FKs.
 * Reversal rows are deleted before originals due to self-referencing RESTRICT constraints.
 */
async function teardownTestWorkspace(ws: TestWorkspace) {
    await db.delete(auditLogs).where(eq(auditLogs.vendorId, ws.vendorId));

    await db
        .delete(inventoryMovements)
        .where(
            and(
                eq(inventoryMovements.vendorId, ws.vendorId),
                isNotNull(inventoryMovements.reversedMovementId),
            ),
        );
    await db
        .delete(inventoryMovements)
        .where(eq(inventoryMovements.vendorId, ws.vendorId));

    await db
        .delete(ledgerEntries)
        .where(
            and(
                eq(ledgerEntries.vendorId, ws.vendorId),
                isNotNull(ledgerEntries.reversedEntryId),
            ),
        );
    await db.delete(ledgerEntries).where(eq(ledgerEntries.vendorId, ws.vendorId));

    await db.delete(bills).where(eq(bills.vendorId, ws.vendorId));
    await db.delete(suppliers).where(eq(suppliers.vendorId, ws.vendorId));

    await db
        .delete(productPriceTiers)
        .where(eq(productPriceTiers.vendorId, ws.vendorId));
    await db
        .delete(productVariants)
        .where(eq(productVariants.vendorId, ws.vendorId));
    await db.delete(products).where(eq(products.vendorId, ws.vendorId));
    await db.delete(categories).where(eq(categories.vendorId, ws.vendorId));

    await db
        .delete(financialAccounts)
        .where(eq(financialAccounts.vendorId, ws.vendorId));
    await db.delete(vendorMembers).where(eq(vendorMembers.vendorId, ws.vendorId));
    await db.delete(vendors).where(eq(vendors.id, ws.vendorId));

    await db.delete(user).where(eq(user.id, ws.ownerUserId));
    await db.delete(user).where(eq(user.id, ws.staffUserId));
}

describe("Products & Inventory Service (Postgres Integration)", () => {
    let wsA: TestWorkspace;
    let wsB: TestWorkspace;

    beforeAll(async () => {
        wsA = await createTestWorkspace("a");
        wsB = await createTestWorkspace("b");
    });

    afterAll(async () => {
        if (wsA) await teardownTestWorkspace(wsA);
        if (wsB) await teardownTestWorkspace(wsB);
    });

    it("prevents lost updates under concurrent restocks and stock adjustments (FOR UPDATE)", async () => {
        const { variants } = await createProduct(wsA.ownerCtx, {
            name: "Concurrency Gloss",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 500_000,
                costPriceKobo: 200_000,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 10,
            },
        });
        const variantId = variants[0]!.id;

        // Fire 5 simultaneous mutations against the exact same variant row:
        // 10 + 5 - 2 + 8 - 3 + 4 = 22
        await Promise.all([
            restockVariant(wsA.ownerCtx, {
                variantId,
                quantity: 5,
                costInputMode: "UNIT_COST",
                amountKobo: 200_000,
                waybillFeeKobo: 0,
                fundingMode: "ALREADY_OWNED",
            }),
            adjustStock(wsA.ownerCtx, {
                variantId,
                mode: "DELTA",
                quantity: -2,
                reason: "DAMAGE",
                note: "Broken in transit",
            }),
            restockVariant(wsA.ownerCtx, {
                variantId,
                quantity: 8,
                costInputMode: "UNIT_COST",
                amountKobo: 200_000,
                waybillFeeKobo: 0,
                fundingMode: "ALREADY_OWNED",
            }),
            adjustStock(wsA.ownerCtx, {
                variantId,
                mode: "DELTA",
                quantity: -3,
                reason: "PROMO_GIFT",
                note: "Influencer PR box",
            }),
            restockVariant(wsA.ownerCtx, {
                variantId,
                quantity: 4,
                costInputMode: "UNIT_COST",
                amountKobo: 200_000,
                waybillFeeKobo: 0,
                fundingMode: "ALREADY_OWNED",
            }),
        ]);

        const [freshVariant] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, variantId));

        const movements = await db
            .select()
            .from(inventoryMovements)
            .where(eq(inventoryMovements.variantId, variantId));

        const sumOfDeltas = movements.reduce((sum, m) => sum + m.changeQty, 0);

        expect(freshVariant!.stockQuantity).toBe(22);
        expect(movements).toHaveLength(6); // 1 opening + 5 concurrent
        expect(sumOfDeltas).toBe(22);
    });

    it("handles part-paid restock with landed cost, inline supplier, reversal, and blocks double-reversal", async () => {
        const { variants } = await createProduct(wsA.ownerCtx, {
            name: "Hydrating Serum",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 1_200_000,
                costPriceKobo: null, // Unknown cost initially
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 0,
            },
        });
        const variantId = variants[0]!.id;

        // 10 units @ ₦5,000 + ₦2,000 waybill = ₦52,000 total (₦5,200/unit landed)
        // Paid ₦20,000 now, ₦32,000 owed to inline-created supplier
        const restock = await restockVariant(wsA.ownerCtx, {
            variantId,
            quantity: 10,
            costInputMode: "UNIT_COST",
            amountKobo: 500_000,
            waybillFeeKobo: 200_000,
            fundingMode: "RECORD_PAYMENT",
            amountPaidNowKobo: 2_000_000,
            accountId: wsA.accountId,
            newSupplierName: "Balogun Main Depot",
            note: "First batch",
        });

        expect(restock.variant.stockQuantity).toBe(10);
        expect(restock.variant.costPriceKobo).toBe(520_000);
        expect(restock.movement.ledgerEntryId).toBeTruthy();
        expect(restock.movement.billId).toBeTruthy();

        const [ledgerRow] = await db
            .select()
            .from(ledgerEntries)
            .where(eq(ledgerEntries.id, restock.movement.ledgerEntryId!));
        expect(ledgerRow!.direction).toBe("OUT");
        expect(ledgerRow!.entryType).toBe("INVENTORY_RESTOCK");
        expect(ledgerRow!.amountKobo).toBe(2_000_000);

        const [billRow] = await db
            .select()
            .from(bills)
            .where(eq(bills.id, restock.movement.billId!));
        expect(billRow!.totalKobo).toBe(5_200_000);
        expect(billRow!.amountPaidKobo).toBe(2_000_000);
        expect(billRow!.status).toBe("PART_PAID");

        // Reverse the restock -> restores stock to 0, restores null cost, cancels bill, reverses bank debit
        const reversal = await reverseRestock(wsA.ownerCtx, {
            movementId: restock.movement.id,
            reasonNote: "Entered wrong supplier invoice",
        });

        expect(reversal.variant.stockQuantity).toBe(0);
        expect(reversal.variant.costPriceKobo).toBeNull();
        expect(reversal.needsCostReview).toBe(false);

        const [cancelledBill] = await db
            .select()
            .from(bills)
            .where(eq(bills.id, restock.movement.billId!));
        expect(cancelledBill!.status).toBe("CANCELLED");

        // Attempting a second reversal on the same movement MUST fail with CONFLICT
        await expect(
            reverseRestock(wsA.ownerCtx, {
                movementId: restock.movement.id,
                reasonNote: "Duplicate click",
            }),
        ).rejects.toMatchObject({
            name: "ProductServiceError",
            code: "CONFLICT",
        });
    });

    it("reverses every split payment and separate waybill debit from a single restock", async () => {
        const { variants } = await createProduct(wsA.ownerCtx, {
            name: "Split Payment Restock",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 20_000,
                costPriceKobo: null,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 0,
            },
        });

        const occurredAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const restock = await restockVariant(wsA.ownerCtx, {
            stops: [
                {
                    items: [
                        {
                            variantId: variants[0]!.id,
                            quantity: 1,
                            costInputMode: "UNIT_COST",
                            amountKobo: 100_000,
                        },
                    ],
                    fundingMode: "RECORD_PAYMENT",
                    payments: [
                        { accountId: wsA.accountId, amountKobo: 40_000 },
                        { accountId: wsA.accountId, amountKobo: 60_000 },
                    ],
                },
            ],
            waybill: {
                amountKobo: 10_000,
                paymentMode: "PAID_SEPARATELY",
                accountId: wsA.accountId,
            },
            occurredAt,
        });

        const [restockAudit] = await db
            .select()
            .from(auditLogs)
            .where(
                and(
                    eq(auditLogs.entityId, variants[0]!.id),
                    eq(auditLogs.action, "VARIANT_RESTOCKED"),
                ),
            );
        const originalLedgerIds = restockAudit!.metadata!.ledgerEntryIds as string[];
        const originalEntries = await db
            .select()
            .from(ledgerEntries)
            .where(inArray(ledgerEntries.id, originalLedgerIds));
        expect(originalEntries).toHaveLength(3);
        expect(originalEntries.every((entry) => entry.occurredAt.getTime() === occurredAt.getTime())).toBe(true);

        await reverseRestock(wsA.ownerCtx, {
            movementId: restock.movement.id,
            reasonNote: "Incorrect market run",
        });

        const reversals = await db
            .select()
            .from(ledgerEntries)
            .where(
                inArray(
                    ledgerEntries.reversedEntryId,
                    originalEntries.map((entry) => entry.id),
                ),
            );
        expect(reversals).toHaveLength(3);
        expect(reversals.every((entry) => entry.direction === "IN")).toBe(true);
    });

    it("allows the same variant at separate market stops and protects shared waybill reversals", async () => {
        const { variants } = await createProduct(wsA.ownerCtx, {
            name: "Multi Stop Restock",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 30_000,
                costPriceKobo: null,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 0,
            },
        });
        const variantId = variants[0]!.id;
        const item = (quantity: number, amountKobo: number) => ({
            variantId,
            quantity,
            costInputMode: "UNIT_COST" as const,
            amountKobo,
        });

        const restock = await restockBatch(wsA.ownerCtx, {
            stops: [
                {
                    items: [item(1, 100_000)],
                    fundingMode: "RECORD_PAYMENT",
                    payments: [{ accountId: wsA.accountId, amountKobo: 100_000 }],
                },
                {
                    items: [item(2, 120_000)],
                    fundingMode: "RECORD_PAYMENT",
                    payments: [{ accountId: wsA.accountId, amountKobo: 240_000 }],
                },
            ],
            waybill: {
                amountKobo: 10_000,
                paymentMode: "PAID_SEPARATELY",
                accountId: wsA.accountId,
            },
        });

        expect(restock.movements).toHaveLength(2);
        expect(restock.updatedVariants[0]!.stockQuantity).toBe(3);
        expect(restock.updatedVariants[0]!.costPriceKobo).toBe(116_667);
        await expect(
            reverseRestock(wsA.ownerCtx, {
                movementId: restock.movements[0]!.id,
                reasonNote: "Shared waybill",
            }),
        ).rejects.toMatchObject({
            name: "ProductServiceError",
            code: "VALIDATION_ERROR",
        });
    });

    it("blocks reversal after a later supplier-bill payment", async () => {
        const { variants } = await createProduct(wsA.ownerCtx, {
            name: "Later Bill Payment",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 20_000,
                costPriceKobo: null,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 0,
            },
        });
        const restock = await restockVariant(wsA.ownerCtx, {
            variantId: variants[0]!.id,
            quantity: 1,
            costInputMode: "UNIT_COST",
            amountKobo: 100_000,
            waybillFeeKobo: 0,
            fundingMode: "RECORD_PAYMENT",
            amountPaidNowKobo: 0,
            newSupplierName: "Later Payment Supplier",
        });
        const [bill] = await db
            .select()
            .from(bills)
            .where(eq(bills.id, restock.movement.billId!));

        await db.insert(ledgerEntries).values({
            vendorId: wsA.vendorId,
            accountId: wsA.accountId,
            direction: "OUT",
            entryType: "BILL_PAYMENT",
            amountKobo: 25_000,
            billId: bill!.id,
            supplierId: bill!.supplierId,
            productId: variants[0]!.productId,
            note: "Later supplier payment",
            occurredAt: new Date(),
            actorUserId: wsA.ownerUserId,
        });
        await db
            .update(bills)
            .set({ amountPaidKobo: 25_000, status: "PART_PAID" })
            .where(eq(bills.id, bill!.id));

        await expect(
            reverseRestock(wsA.ownerCtx, {
                movementId: restock.movement.id,
                reasonNote: "Do not cancel paid bill",
            }),
        ).rejects.toMatchObject({
            name: "ProductServiceError",
            code: "VALIDATION_ERROR",
        });
    });

    it("warns when stock adjustments fall below reserved quantities", async () => {
        const { variants } = await createProduct(wsA.ownerCtx, {
            name: "Reserved Stock Warning",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 20_000,
                costPriceKobo: 10_000,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 5,
            },
        });
        const variantId = variants[0]!.id;
        await db
            .update(productVariants)
            .set({ reservedQuantity: 3 })
            .where(eq(productVariants.id, variantId));

        const adjustment = await adjustStock(wsA.ownerCtx, {
            variantId,
            mode: "SET_COUNT",
            quantity: 2,
            reason: "MANUAL_ADJUSTMENT",
        });
        expect(adjustment.warning).toContain("below the reserved quantity");

        const batchAdjustment = await batchAdjustStock(wsA.ownerCtx, {
            items: [
                {
                    variantId,
                    actualCount: 1,
                    reason: "MANUAL_ADJUSTMENT",
                },
            ],
        });
        expect(batchAdjustment.warnings).toEqual([
            {
                variantId,
                message:
                    "The new shelf quantity is below the reserved quantity; some existing orders may not be fulfillable.",
            },
        ]);
    });

    it("applies bulk price changes to variant and pack prices with kobo rounding", async () => {
        const { product, variants } = await createProduct(wsA.ownerCtx, {
            name: "Bulk Tier Pricing",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 1_000,
                costPriceKobo: 500,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 0,
                priceTiers: [
                    { minQty: 2, unitPriceKobo: 555, label: "Pack" },
                ],
            },
        });

        await bulkUpdateProducts(wsA.ownerCtx, {
            operation: "ADJUST_PRICE",
            productIds: [product.id],
            mode: "PERCENT",
            delta: 10,
        });

        const [variant] = await db
            .select()
            .from(productVariants)
            .where(eq(productVariants.id, variants[0]!.id));
        const [tier] = await db
            .select()
            .from(productPriceTiers)
            .where(eq(productPriceTiers.variantId, variants[0]!.id));

        expect(variant!.sellingPriceKobo).toBe(1_100);
        expect(tier!.unitPriceKobo).toBe(611);
    });

    it("redacts cost data server-side for STAFF and blocks privileged cost mutations", async () => {
        const { product, variants } = await createProduct(wsA.ownerCtx, {
            name: "Private Margin Oil",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 800_000,
                costPriceKobo: 350_000,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 5,
            },
        });
        const variantId = variants[0]!.id;

        const staffList = await listProducts(wsA.staffCtx);
        const staffItem = staffList.find((p) => p.id === product.id)!;
        expect(staffItem.variants[0]!.costPriceKobo).toBeNull();

        const staffDetail = await getProductDetail(wsA.staffCtx, product.id);
        expect(staffDetail!.canViewCosts).toBe(false);
        expect(staffDetail!.variants[0]!.costPriceKobo).toBeNull();
        expect(staffDetail!.movements[0]!.unitCostKobo).toBeNull();

        const staffSummary = await getInventorySummary(wsA.staffCtx);
        expect(staffSummary.totalInventoryValueKobo).toBeNull();
        expect(staffSummary.missingCostVariantsCount).toBeNull();

        const staffCopy = await duplicateProduct(wsA.staffCtx, {
            productId: product.id,
        });
        expect(staffCopy.variants[0]!.costPriceKobo).toBeNull();

        await expect(
            updateVariant(wsA.ownerCtx, {
                variantId,
                label: variants[0]!.label,
                sellingPriceKobo: variants[0]!.sellingPriceKobo,
                trackStock: true,
                allowBackorder: false,
                isActive: false,
            }),
        ).rejects.toMatchObject({
            name: "ProductServiceError",
            code: "VALIDATION_ERROR",
        });

        await expect(
            restockVariant(wsA.staffCtx, {
                variantId,
                quantity: 2,
                costInputMode: "UNIT_COST",
                amountKobo: 350_000,
                waybillFeeKobo: 0,
                fundingMode: "ALREADY_OWNED",
            }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        await expect(
            correctAverageCost(wsA.staffCtx, {
                variantId,
                newCostPriceKobo: 400_000,
                reasonNote: "Unauthorized edit",
            }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("enforces strict multi-tenant isolation (Vendor B cannot read or mutate Vendor A)", async () => {
        const { product, variants } = await createProduct(wsA.ownerCtx, {
            name: "Vendor A Exclusive",
            type: "PRODUCT",
            status: "ACTIVE",
            hasVariants: false,
            defaultVariant: {
                sellingPriceKobo: 600_000,
                costPriceKobo: 250_000,
                trackStock: true,
                allowBackorder: false,
                openingStockQty: 7,
            },
        });
        const variantId = variants[0]!.id;

        // Cross-tenant read returns null
        const crossRead = await getProductDetail(wsB.ownerCtx, product.id);
        expect(crossRead).toBeNull();

        // Cross-tenant mutations all fail with NOT_FOUND
        await expect(
            updateProduct(wsB.ownerCtx, {
                productId: product.id,
                name: "Hijacked",
                type: "PRODUCT",
                status: "ARCHIVED",
            }),
        ).rejects.toBeInstanceOf(ProductServiceError);

        await expect(
            restockVariant(wsB.ownerCtx, {
                variantId,
                quantity: 100,
                costInputMode: "UNIT_COST",
                amountKobo: 100,
                waybillFeeKobo: 0,
                fundingMode: "ALREADY_OWNED",
            }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });

        await expect(
            adjustStock(wsB.ownerCtx, {
                variantId,
                mode: "DELTA",
                quantity: -5,
                reason: "DAMAGE",
            }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });

        // Confirm Vendor A's product & stock remained completely untouched
        const intact = await getProductDetail(wsA.ownerCtx, product.id);
        expect(intact!.name).toBe("Vendor A Exclusive");
        expect(intact!.variants[0]!.stockQuantity).toBe(7);
    });
});