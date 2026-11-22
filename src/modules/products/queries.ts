import {
    and,
    asc,
    desc,
    eq,
    gte,
    ilike,
    inArray,
    lte,
    ne,
    or,
    sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
    categories,
    financialAccounts,
    inventoryMovements,
    productPriceTiers,
    products,
    productVariants,
    suppliers,
} from "@/db/schema";
import {
    canViewCostPrices,
    type InventoryMovementReason,
    type ProductStatus,
    type ProductType,
    type VendorMemberRole,
} from "@/modules/products/constants";

export type ProductQueryContext = {
    vendorId: string;
    role: VendorMemberRole;
};

export type ProductSortOption =
    | "updated_desc"
    | "newest"
    | "name_asc"
    | "price_asc"
    | "price_desc"
    | "stock_asc"
    | "margin_asc"
    | "value_desc";

export type ListProductsFilters = {
    search?: string;
    categoryId?: string;
    status?: ProductStatus | "ALL_ACTIVE_AND_DRAFT" | "ALL";
    type?: ProductType | "ALL";
    stockFilter?:
    | "ALL"
    | "IN_STOCK"
    | "LOW_STOCK"
    | "OUT_OF_STOCK"
    | "LOW_OR_OUT"
    | "UNTRACKED";
    marginFilter?: "ALL" | "MISSING_COST" | "NEGATIVE" | "UNDER_20";
    hasPriceTiers?: boolean;
    hasPromoPrice?: boolean;
    sortBy?: ProductSortOption;
};

export type ListTrackedVariantsFilters = {
    tab?: "ATTENTION" | "STOCKTAKE" | "MISSING_COST" | "ALL";
    search?: string;
    categoryId?: string;
};

export type ListInventoryMovementsFilters = {
    search?: string;
    reason?: InventoryMovementReason | "ALL";
    productId?: string;
    dateFrom?: Date;
    dateTo?: Date;
    limit?: number;
    offset?: number;
};

function redactCost(
    costKobo: number | null,
    allowCost: boolean,
): number | null {
    return allowCost ? costKobo : null;
}

/** Escapes %, _, and \ so user search strings are matched literally in ILIKE. */
function escapeLikePattern(input: string): string {
    return input.replace(/[\\%_]/g, "\\$&");
}

/**
 * Returns rounded margin percentage, or null when sellingPrice <= 0 or cost is unknown/redacted.
 * Prevents NaN / -Infinity from free promos or missing costs.
 */
function calculateMarginPercent(
    sellingPriceKobo: number,
    costPriceKobo: number | null,
    allowCost: boolean,
): number | null {
    if (!allowCost || costPriceKobo === null || sellingPriceKobo <= 0) {
        return null;
    }
    return Math.round(
        ((sellingPriceKobo - costPriceKobo) / sellingPriceKobo) * 1000,
    ) / 10;
}

/**
 * Batch-checks which RESTOCK movements have already been reversed or belong to
 * a multi-item batch sharing a bill/ledger entry (so the UI knows exact `isReversed` and `canUndo`).
 */
async function resolveRestockUndoState(
    vendorId: string,
    allowCost: boolean,
    movements: Array<{
        id: string;
        reason: string;
        billId: string | null;
        ledgerEntryId: string | null;
    }>,
) {
    const restockRows = movements.filter((m) => m.reason === "RESTOCK");
    if (restockRows.length === 0) {
        return {
            reversedIds: new Set<string>(),
            sharedBatchMovementIds: new Set<string>(),
        };
    }

    const restockIds = restockRows.map((m) => m.id);
    const billIds = Array.from(
        new Set(
            restockRows
                .map((m) => m.billId)
                .filter((id): id is string => id !== null),
        ),
    );
    const ledgerIds = Array.from(
        new Set(
            restockRows
                .map((m) => m.ledgerEntryId)
                .filter((id): id is string => id !== null),
        ),
    );

    const [reversalRows, sharedBillRows, sharedLedgerRows] = await Promise.all([
        db
            .select({ reversedMovementId: inventoryMovements.reversedMovementId })
            .from(inventoryMovements)
            .where(
                and(
                    eq(inventoryMovements.vendorId, vendorId),
                    inArray(inventoryMovements.reversedMovementId, restockIds),
                ),
            ),

        allowCost && billIds.length > 0
            ? db
                .select({
                    id: inventoryMovements.id,
                    billId: inventoryMovements.billId,
                })
                .from(inventoryMovements)
                .where(
                    and(
                        eq(inventoryMovements.vendorId, vendorId),
                        eq(inventoryMovements.reason, "RESTOCK"),
                        inArray(inventoryMovements.billId, billIds),
                    ),
                )
            : Promise.resolve([]),

        allowCost && ledgerIds.length > 0
            ? db
                .select({
                    id: inventoryMovements.id,
                    ledgerEntryId: inventoryMovements.ledgerEntryId,
                })
                .from(inventoryMovements)
                .where(
                    and(
                        eq(inventoryMovements.vendorId, vendorId),
                        eq(inventoryMovements.reason, "RESTOCK"),
                        inArray(inventoryMovements.ledgerEntryId, ledgerIds),
                    ),
                )
            : Promise.resolve([]),
    ]);

    const reversedIds = new Set(
        reversalRows
            .map((r) => r.reversedMovementId)
            .filter((id): id is string => id !== null),
    );

    const billCounts = new Map<string, number>();
    for (const r of sharedBillRows) {
        if (r.billId) {
            billCounts.set(r.billId, (billCounts.get(r.billId) ?? 0) + 1);
        }
    }

    const ledgerCounts = new Map<string, number>();
    for (const r of sharedLedgerRows) {
        if (r.ledgerEntryId) {
            ledgerCounts.set(
                r.ledgerEntryId,
                (ledgerCounts.get(r.ledgerEntryId) ?? 0) + 1,
            );
        }
    }

    const sharedBatchMovementIds = new Set<string>();
    for (const m of restockRows) {
        const hasSharedBill =
            m.billId !== null && (billCounts.get(m.billId) ?? 0) > 1;
        const hasSharedLedger =
            m.ledgerEntryId !== null &&
            (ledgerCounts.get(m.ledgerEntryId) ?? 0) > 1;
        if (hasSharedBill || hasSharedLedger) {
            sharedBatchMovementIds.add(m.id);
        }
    }

    return { reversedIds, sharedBatchMovementIds };
}

export async function listProducts(
    ctx: ProductQueryContext,
    filters: ListProductsFilters = {},
) {
    const allowCost = canViewCostPrices(ctx.role);
    const conditions = [eq(products.vendorId, ctx.vendorId)];

    if (
        filters.status &&
        filters.status !== "ALL_ACTIVE_AND_DRAFT" &&
        filters.status !== "ALL"
    ) {
        conditions.push(eq(products.status, filters.status));
    } else if (!filters.status || filters.status === "ALL_ACTIVE_AND_DRAFT") {
        conditions.push(ne(products.status, "ARCHIVED"));
    }

    if (filters.categoryId) {
        conditions.push(eq(products.categoryId, filters.categoryId));
    }

    if (filters.type && filters.type !== "ALL") {
        conditions.push(eq(products.type, filters.type));
    }

    if (filters.search?.trim()) {
        const pattern = `%${escapeLikePattern(filters.search.trim())}%`;
        conditions.push(
            or(
                ilike(products.name, pattern),
                ilike(products.description, pattern),
                sql`EXISTS (
                    SELECT 1 FROM product_variants pv
                    WHERE pv.vendor_id = ${ctx.vendorId}
                      AND pv.product_id = ${products.id}
                      AND (pv.label ILIKE ${pattern} ESCAPE '\\' OR pv.sku ILIKE ${pattern} ESCAPE '\\')
                )`,
            )!,
        );
    }

    const productRows = await db
        .select({
            id: products.id,
            name: products.name,
            description: products.description,
            categoryId: products.categoryId,
            categoryName: categories.name,
            type: products.type,
            status: products.status,
            unit: products.unit,
            imageUrl: products.imageUrl,
            createdAt: products.createdAt,
            updatedAt: products.updatedAt,
        })
        .from(products)
        .leftJoin(
            categories,
            and(
                eq(categories.id, products.categoryId),
                eq(categories.vendorId, ctx.vendorId),
            ),
        )
        .where(and(...conditions))
        .orderBy(desc(products.updatedAt));

    if (productRows.length === 0) {
        return [];
    }

    const productIds = productRows.map((p) => p.id);

    const variantRows = await db
        .select()
        .from(productVariants)
        .where(
            and(
                eq(productVariants.vendorId, ctx.vendorId),
                inArray(productVariants.productId, productIds),
            ),
        )
        .orderBy(desc(productVariants.isDefault), asc(productVariants.createdAt));

    const variantIds = variantRows.map((v) => v.id);
    const tierRows =
        variantIds.length > 0
            ? await db
                .select()
                .from(productPriceTiers)
                .where(
                    and(
                        eq(productPriceTiers.vendorId, ctx.vendorId),
                        inArray(productPriceTiers.variantId, variantIds),
                    ),
                )
                .orderBy(asc(productPriceTiers.minQty))
            : [];

    const tiersByVariant = new Map<string, typeof tierRows>();
    for (const tier of tierRows) {
        const existing = tiersByVariant.get(tier.variantId) ?? [];
        existing.push(tier);
        tiersByVariant.set(tier.variantId, existing);
    }

    const variantsByProduct = new Map<
        string,
        Array<
            (typeof variantRows)[number] & {
                availableQuantity: number;
                isLowStock: boolean;
                isOutOfStock: boolean;
                marginPercent: number | null;
                stockValueKobo: number | null;
                priceTiers: typeof tierRows;
            }
        >
    >();

    for (const v of variantRows) {
        const availableQuantity = v.stockQuantity - v.reservedQuantity;
        const isOutOfStock = v.trackStock && availableQuantity <= 0;
        const isLowStock =
            v.trackStock &&
            !isOutOfStock &&
            v.lowStockThreshold !== null &&
            availableQuantity <= v.lowStockThreshold;
        const redactedCost = redactCost(v.costPriceKobo, allowCost);
        const marginPercent = calculateMarginPercent(
            v.sellingPriceKobo,
            redactedCost,
            allowCost,
        );
        const stockValueKobo =
            allowCost && v.trackStock && redactedCost !== null
                ? Math.max(0, v.stockQuantity) * redactedCost
                : null;

        const list = variantsByProduct.get(v.productId) ?? [];
        list.push({
            ...v,
            costPriceKobo: redactedCost,
            availableQuantity,
            isLowStock,
            isOutOfStock,
            marginPercent,
            stockValueKobo,
            priceTiers: tiersByVariant.get(v.id) ?? [],
        });
        variantsByProduct.set(v.productId, list);
    }

    let enriched = productRows.map((product) => {
        const variants = variantsByProduct.get(product.id) ?? [];
        const activeVariants = variants.filter((v) => v.isActive);
        const rollupPool = activeVariants.length > 0 ? activeVariants : variants;
        const trackedVariants = activeVariants.filter((v) => v.trackStock);

        const prices = rollupPool.map((v) => v.sellingPriceKobo);
        const minSellingPriceKobo = prices.length > 0 ? Math.min(...prices) : 0;
        const maxSellingPriceKobo = prices.length > 0 ? Math.max(...prices) : 0;

        const totalStockQuantity = trackedVariants.reduce(
            (sum, v) => sum + v.stockQuantity,
            0,
        );
        const totalReservedQuantity = trackedVariants.reduce(
            (sum, v) => sum + v.reservedQuantity,
            0,
        );
        const totalAvailableQuantity = trackedVariants.reduce(
            (sum, v) => sum + v.availableQuantity,
            0,
        );
        const hasLowStock = trackedVariants.some((v) => v.isLowStock);
        const hasOutOfStock = trackedVariants.some((v) => v.isOutOfStock);
        const hasMissingCost = allowCost
            ? activeVariants.some((v) => v.costPriceKobo === null)
            : false;

        const margins = allowCost
            ? activeVariants
                .map((v) => v.marginPercent)
                .filter((m): m is number => m !== null)
            : [];
        const lowestMarginPercent =
            margins.length > 0 ? Math.min(...margins) : null;

        const totalStockValueKobo = allowCost
            ? trackedVariants.reduce(
                (sum, v) => sum + (v.stockValueKobo ?? 0),
                0,
            )
            : null;

        const hasPriceTiers = activeVariants.some(
            (v) => v.priceTiers.length > 0,
        );
        const hasPromoPrice = activeVariants.some(
            (v) =>
                v.compareAtPriceKobo !== null &&
                v.compareAtPriceKobo > v.sellingPriceKobo,
        );

        const isSimpleProduct =
            variants.length === 1 && variants[0]!.isDefault === true;

        return {
            ...product,
            isSimpleProduct,
            variants,
            minSellingPriceKobo,
            maxSellingPriceKobo,
            tracksAnyStock: trackedVariants.length > 0,
            totalStockQuantity,
            totalReservedQuantity,
            totalAvailableQuantity,
            hasLowStock,
            hasOutOfStock,
            hasMissingCost,
            lowestMarginPercent,
            totalStockValueKobo,
            hasPriceTiers,
            hasPromoPrice,
        };
    });

    // Stock filters
    if (filters.stockFilter === "IN_STOCK") {
        enriched = enriched.filter(
            (p) => p.tracksAnyStock && !p.hasOutOfStock && !p.hasLowStock,
        );
    } else if (filters.stockFilter === "LOW_STOCK") {
        enriched = enriched.filter((p) => p.hasLowStock);
    } else if (filters.stockFilter === "OUT_OF_STOCK") {
        enriched = enriched.filter((p) => p.hasOutOfStock);
    } else if (filters.stockFilter === "LOW_OR_OUT") {
        enriched = enriched.filter((p) => p.hasLowStock || p.hasOutOfStock);
    } else if (filters.stockFilter === "UNTRACKED") {
        enriched = enriched.filter((p) => !p.tracksAnyStock);
    }

    // Pricing filters
    if (filters.hasPriceTiers) {
        enriched = enriched.filter((p) => p.hasPriceTiers);
    }
    if (filters.hasPromoPrice) {
        enriched = enriched.filter((p) => p.hasPromoPrice);
    }

    // Margin filters (RBAC oracle guard: silently ignored for STAFF)
    if (allowCost && filters.marginFilter && filters.marginFilter !== "ALL") {
        if (filters.marginFilter === "MISSING_COST") {
            enriched = enriched.filter((p) => p.hasMissingCost);
        } else if (filters.marginFilter === "NEGATIVE") {
            enriched = enriched.filter(
                (p) => p.lowestMarginPercent !== null && p.lowestMarginPercent < 0,
            );
        } else if (filters.marginFilter === "UNDER_20") {
            enriched = enriched.filter(
                (p) =>
                    p.lowestMarginPercent !== null && p.lowestMarginPercent < 20,
            );
        }
    }

    // Sorting (RBAC oracle guard: cost-based sorts fall back to updated_desc for STAFF)
    let effectiveSort: ProductSortOption = filters.sortBy ?? "updated_desc";
    if (
        !allowCost &&
        (effectiveSort === "margin_asc" || effectiveSort === "value_desc")
    ) {
        effectiveSort = "updated_desc";
    }

    if (effectiveSort === "newest") {
        enriched.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    } else if (effectiveSort === "name_asc") {
        enriched.sort((a, b) => a.name.localeCompare(b.name));
    } else if (effectiveSort === "price_asc") {
        enriched.sort((a, b) => a.minSellingPriceKobo - b.minSellingPriceKobo);
    } else if (effectiveSort === "price_desc") {
        enriched.sort((a, b) => b.maxSellingPriceKobo - a.maxSellingPriceKobo);
    } else if (effectiveSort === "stock_asc") {
        enriched.sort((a, b) => {
            if (a.tracksAnyStock !== b.tracksAnyStock) {
                return a.tracksAnyStock ? -1 : 1;
            }
            return a.totalAvailableQuantity - b.totalAvailableQuantity;
        });
    } else if (effectiveSort === "margin_asc") {
        enriched.sort((a, b) => {
            if (a.lowestMarginPercent === null && b.lowestMarginPercent === null) {
                return 0;
            }
            if (a.lowestMarginPercent === null) return 1;
            if (b.lowestMarginPercent === null) return -1;
            return a.lowestMarginPercent - b.lowestMarginPercent;
        });
    } else if (effectiveSort === "value_desc") {
        enriched.sort(
            (a, b) => (b.totalStockValueKobo ?? 0) - (a.totalStockValueKobo ?? 0),
        );
    }

    return enriched;
}

export async function getProductDetail(
    ctx: ProductQueryContext,
    productId: string,
) {
    const allowCost = canViewCostPrices(ctx.role);

    const [product] = await db
        .select({
            id: products.id,
            vendorId: products.vendorId,
            name: products.name,
            description: products.description,
            categoryId: products.categoryId,
            categoryName: categories.name,
            type: products.type,
            status: products.status,
            unit: products.unit,
            imageUrl: products.imageUrl,
            createdAt: products.createdAt,
            updatedAt: products.updatedAt,
        })
        .from(products)
        .leftJoin(
            categories,
            and(
                eq(categories.id, products.categoryId),
                eq(categories.vendorId, ctx.vendorId),
            ),
        )
        .where(and(eq(products.vendorId, ctx.vendorId), eq(products.id, productId)))
        .limit(1);

    if (!product) {
        return null;
    }

    const variantRows = await db
        .select()
        .from(productVariants)
        .where(
            and(
                eq(productVariants.vendorId, ctx.vendorId),
                eq(productVariants.productId, product.id),
            ),
        )
        .orderBy(desc(productVariants.isDefault), asc(productVariants.createdAt));

    const variantIds = variantRows.map((v) => v.id);

    const [tierRows, movementRows] = await Promise.all([
        variantIds.length > 0
            ? db
                .select()
                .from(productPriceTiers)
                .where(
                    and(
                        eq(productPriceTiers.vendorId, ctx.vendorId),
                        inArray(productPriceTiers.variantId, variantIds),
                    ),
                )
                .orderBy(asc(productPriceTiers.minQty))
            : Promise.resolve([]),

        variantIds.length > 0
            ? db
                .select()
                .from(inventoryMovements)
                .where(
                    and(
                        eq(inventoryMovements.vendorId, ctx.vendorId),
                        inArray(inventoryMovements.variantId, variantIds),
                    ),
                )
                .orderBy(desc(inventoryMovements.createdAt))
                .limit(50)
            : Promise.resolve([]),
    ]);

    const { reversedIds, sharedBatchMovementIds } =
        await resolveRestockUndoState(ctx.vendorId, allowCost, movementRows);

    const tiersByVariant = new Map<string, typeof tierRows>();
    for (const tier of tierRows) {
        const existing = tiersByVariant.get(tier.variantId) ?? [];
        existing.push(tier);
        tiersByVariant.set(tier.variantId, existing);
    }

    const variants = variantRows.map((v) => {
        const availableQuantity = v.stockQuantity - v.reservedQuantity;
        const isOutOfStock = v.trackStock && availableQuantity <= 0;
        const isLowStock =
            v.trackStock &&
            !isOutOfStock &&
            v.lowStockThreshold !== null &&
            availableQuantity <= v.lowStockThreshold;
        const redactedCost = redactCost(v.costPriceKobo, allowCost);

        return {
            ...v,
            costPriceKobo: redactedCost,
            availableQuantity,
            isLowStock,
            isOutOfStock,
            marginPercent: calculateMarginPercent(
                v.sellingPriceKobo,
                redactedCost,
                allowCost,
            ),
            stockValueKobo:
                allowCost && v.trackStock && redactedCost !== null
                    ? Math.max(0, v.stockQuantity) * redactedCost
                    : null,
            priceTiers: tiersByVariant.get(v.id) ?? [],
        };
    });

    const movements = movementRows.map((m) => {
        const isReversed = reversedIds.has(m.id);
        const isSharedBatchRestock = sharedBatchMovementIds.has(m.id);
        return {
            ...m,
            unitCostKobo: redactCost(m.unitCostKobo, allowCost),
            isReversed,
            isSharedBatchRestock,
            canUndo:
                allowCost &&
                m.reason === "RESTOCK" &&
                !isReversed &&
                !isSharedBatchRestock,
        };
    });

    return {
        ...product,
        isSimpleProduct: variants.length === 1 && variants[0]!.isDefault === true,
        variants,
        movements,
        canViewCosts: allowCost,
    };
}

export async function getInventorySummary(ctx: ProductQueryContext) {
    const allowCost = canViewCostPrices(ctx.role);

    const rows = await db
        .select({
            productId: products.id,
            productStatus: products.status,
            trackStock: productVariants.trackStock,
            stockQuantity: productVariants.stockQuantity,
            reservedQuantity: productVariants.reservedQuantity,
            lowStockThreshold: productVariants.lowStockThreshold,
            costPriceKobo: productVariants.costPriceKobo,
            variantActive: productVariants.isActive,
        })
        .from(productVariants)
        .innerJoin(
            products,
            and(
                eq(products.id, productVariants.productId),
                eq(products.vendorId, ctx.vendorId),
            ),
        )
        .where(
            and(
                eq(productVariants.vendorId, ctx.vendorId),
                ne(products.status, "ARCHIVED"),
                eq(productVariants.isActive, true),
            ),
        );

    const uniqueProductIds = new Set<string>();
    let lowStockVariantsCount = 0;
    let outOfStockVariantsCount = 0;
    let missingCostVariantsCount = 0;
    let totalInventoryValueKobo = 0;

    for (const row of rows) {
        uniqueProductIds.add(row.productId);

        if (row.costPriceKobo === null) {
            missingCostVariantsCount += 1;
        }

        if (row.trackStock) {
            const available = row.stockQuantity - row.reservedQuantity;
            if (available <= 0) {
                outOfStockVariantsCount += 1;
            } else if (
                row.lowStockThreshold !== null &&
                available <= row.lowStockThreshold
            ) {
                lowStockVariantsCount += 1;
            }

            if (allowCost && row.costPriceKobo !== null && row.stockQuantity > 0) {
                totalInventoryValueKobo += row.stockQuantity * row.costPriceKobo;
            }
        }
    }

    return {
        activeProductsCount: uniqueProductIds.size,
        activeVariantsCount: rows.length,
        lowStockVariantsCount,
        outOfStockVariantsCount,
        missingCostVariantsCount: allowCost ? missingCostVariantsCount : null,
        totalInventoryValueKobo: allowCost ? totalInventoryValueKobo : null,
    };
}

/**
 * Flat variant-level shelf query powering `/inventory` (Needs Attention, Stocktake,
 * Missing Cost tabs, and Printable Clipboard/Valuation sheets).
 */
export async function listTrackedVariants(
    ctx: ProductQueryContext,
    filters: ListTrackedVariantsFilters = {},
) {
    const allowCost = canViewCostPrices(ctx.role);
    const tab = filters.tab ?? "ATTENTION";

    if (tab === "MISSING_COST" && !allowCost) {
        return [];
    }

    const conditions = [
        eq(productVariants.vendorId, ctx.vendorId),
        eq(productVariants.isActive, true),
        eq(productVariants.trackStock, true),
        ne(products.status, "ARCHIVED"),
    ];

    if (filters.categoryId) {
        conditions.push(eq(products.categoryId, filters.categoryId));
    }

    if (filters.search?.trim()) {
        const pattern = `%${escapeLikePattern(filters.search.trim())}%`;
        conditions.push(
            or(
                ilike(products.name, pattern),
                ilike(productVariants.label, pattern),
                ilike(productVariants.sku, pattern),
            )!,
        );
    }

    const rows = await db
        .select({
            variantId: productVariants.id,
            productId: products.id,
            productName: products.name,
            productStatus: products.status,
            productUnit: products.unit,
            imageUrl: products.imageUrl,
            categoryId: products.categoryId,
            categoryName: categories.name,
            variantLabel: productVariants.label,
            isDefault: productVariants.isDefault,
            sku: productVariants.sku,
            sellingPriceKobo: productVariants.sellingPriceKobo,
            costPriceKobo: productVariants.costPriceKobo,
            stockQuantity: productVariants.stockQuantity,
            reservedQuantity: productVariants.reservedQuantity,
            lowStockThreshold: productVariants.lowStockThreshold,
        })
        .from(productVariants)
        .innerJoin(
            products,
            and(
                eq(products.id, productVariants.productId),
                eq(products.vendorId, ctx.vendorId),
            ),
        )
        .leftJoin(
            categories,
            and(
                eq(categories.id, products.categoryId),
                eq(categories.vendorId, ctx.vendorId),
            ),
        )
        .where(and(...conditions))
        .orderBy(asc(products.name), asc(productVariants.label));

    let enriched = rows.map((row) => {
        const availableQuantity = row.stockQuantity - row.reservedQuantity;
        const isOutOfStock = availableQuantity <= 0;
        const isLowStock =
            !isOutOfStock &&
            row.lowStockThreshold !== null &&
            availableQuantity <= row.lowStockThreshold;
        const stockState: "OUT" | "LOW" | "OK" = isOutOfStock
            ? "OUT"
            : isLowStock
                ? "LOW"
                : "OK";
        const redactedCost = redactCost(row.costPriceKobo, allowCost);

        return {
            ...row,
            costPriceKobo: redactedCost,
            availableQuantity,
            isOutOfStock,
            isLowStock,
            stockState,
            hasMissingCost: allowCost ? redactedCost === null : false,
            marginPercent: calculateMarginPercent(
                row.sellingPriceKobo,
                redactedCost,
                allowCost,
            ),
            stockValueKobo:
                allowCost && redactedCost !== null
                    ? Math.max(0, row.stockQuantity) * redactedCost
                    : null,
        };
    });

    if (tab === "ATTENTION") {
        enriched = enriched
            .filter((r) => r.isOutOfStock || r.isLowStock || r.hasMissingCost)
            .sort((a, b) => {
                const rank = (s: "OUT" | "LOW" | "OK") =>
                    s === "OUT" ? 0 : s === "LOW" ? 1 : 2;
                if (rank(a.stockState) !== rank(b.stockState)) {
                    return rank(a.stockState) - rank(b.stockState);
                }
                return a.availableQuantity - b.availableQuantity;
            });
    } else if (tab === "MISSING_COST") {
        enriched = enriched.filter((r) => r.hasMissingCost);
    }

    return enriched;
}

/**
 * Cross-product stock movement audit feed powering `/inventory` Stock History tab.
 */
export async function listInventoryMovements(
    ctx: ProductQueryContext,
    filters: ListInventoryMovementsFilters = {},
) {
    const allowCost = canViewCostPrices(ctx.role);
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
    const offset = Math.max(filters.offset ?? 0, 0);

    const conditions = [eq(inventoryMovements.vendorId, ctx.vendorId)];

    if (filters.reason && filters.reason !== "ALL") {
        conditions.push(eq(inventoryMovements.reason, filters.reason));
    }
    if (filters.productId) {
        conditions.push(eq(products.id, filters.productId));
    }
    if (filters.dateFrom) {
        conditions.push(gte(inventoryMovements.createdAt, filters.dateFrom));
    }
    if (filters.dateTo) {
        conditions.push(lte(inventoryMovements.createdAt, filters.dateTo));
    }
    if (filters.search?.trim()) {
        const pattern = `%${escapeLikePattern(filters.search.trim())}%`;
        conditions.push(
            or(
                ilike(products.name, pattern),
                ilike(productVariants.label, pattern),
                ilike(productVariants.sku, pattern),
                ilike(inventoryMovements.note, pattern),
            )!,
        );
    }

    const rows = await db
        .select({
            id: inventoryMovements.id,
            createdAt: inventoryMovements.createdAt,
            variantId: inventoryMovements.variantId,
            productId: products.id,
            productName: products.name,
            productUnit: products.unit,
            variantLabel: productVariants.label,
            isDefaultVariant: productVariants.isDefault,
            sku: productVariants.sku,
            changeQty: inventoryMovements.changeQty,
            balanceAfter: inventoryMovements.balanceAfter,
            unitCostKobo: inventoryMovements.unitCostKobo,
            reason: inventoryMovements.reason,
            note: inventoryMovements.note,
            billId: inventoryMovements.billId,
            ledgerEntryId: inventoryMovements.ledgerEntryId,
            orderId: inventoryMovements.orderId,
            reversedMovementId: inventoryMovements.reversedMovementId,
            actorUserId: inventoryMovements.actorUserId,
        })
        .from(inventoryMovements)
        .innerJoin(
            productVariants,
            and(
                eq(productVariants.id, inventoryMovements.variantId),
                eq(productVariants.vendorId, ctx.vendorId),
            ),
        )
        .innerJoin(
            products,
            and(
                eq(products.id, productVariants.productId),
                eq(products.vendorId, ctx.vendorId),
            ),
        )
        .where(and(...conditions))
        .orderBy(desc(inventoryMovements.createdAt))
        .limit(limit + 1)
        .offset(offset);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    const { reversedIds, sharedBatchMovementIds } =
        await resolveRestockUndoState(ctx.vendorId, allowCost, pageRows);

    const items = pageRows.map((m) => {
        const isReversed = reversedIds.has(m.id);
        const isSharedBatchRestock = sharedBatchMovementIds.has(m.id);
        return {
            ...m,
            unitCostKobo: redactCost(m.unitCostKobo, allowCost),
            isReversed,
            isSharedBatchRestock,
            canUndo:
                allowCost &&
                m.reason === "RESTOCK" &&
                !isReversed &&
                !isSharedBatchRestock,
        };
    });

    return {
        items,
        hasMore,
        nextOffset: hasMore ? offset + limit : null,
    };
}

/**
 * Loads dropdown selectors for catalog & restock forms.
 * Strictly omits suppliers and financial accounts for non-cost-privileged roles (STAFF).
 */
export async function listCatalogSelectors(ctx: ProductQueryContext) {
    const allowCost = canViewCostPrices(ctx.role);

    const [categoryList, supplierList, accountList] = await Promise.all([
        db
            .select({
                id: categories.id,
                name: categories.name,
                slug: categories.slug,
            })
            .from(categories)
            .where(
                and(
                    eq(categories.vendorId, ctx.vendorId),
                    eq(categories.isActive, true),
                ),
            )
            .orderBy(asc(categories.sortOrder), asc(categories.name)),

        allowCost
            ? db
                .select({
                    id: suppliers.id,
                    name: suppliers.name,
                    phone: suppliers.phone,
                })
                .from(suppliers)
                .where(
                    and(
                        eq(suppliers.vendorId, ctx.vendorId),
                        eq(suppliers.isActive, true),
                    ),
                )
                .orderBy(asc(suppliers.name))
            : Promise.resolve([]),

        allowCost
            ? db
                .select({
                    id: financialAccounts.id,
                    name: financialAccounts.name,
                    type: financialAccounts.type,
                    bankName: financialAccounts.bankName,
                })
                .from(financialAccounts)
                .where(
                    and(
                        eq(financialAccounts.vendorId, ctx.vendorId),
                        eq(financialAccounts.isActive, true),
                    ),
                )
                .orderBy(asc(financialAccounts.createdAt))
            : Promise.resolve([]),
    ]);

    return {
        categories: categoryList,
        suppliers: supplierList,
        accounts: accountList,
    };
}