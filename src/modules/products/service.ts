import {
    and,
    asc,
    desc,
    eq,
    inArray,
    isNull,
    ne,
    notInArray,
    sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
    auditLogs,
    bills,
    categories,
    entityTags,
    financialAccounts,
    inventoryMovements,
    ledgerEntries,
    orderItems,
    productPriceTiers,
    productImageUploads,
    products,
    productVariants,
    suppliers,
} from "@/db/schema";
import {
    canViewCostPrices,
    MOVEMENT_REASON_META,
    PRODUCT_TYPE_META,
    SYSTEM_DEFAULT_VARIANT_LABEL,
    type VendorMemberRole,
} from "./constants";
import {
    addVariantSchema,
    adjustStockSchema,
    batchAdjustStockSchema,
    bulkUpdateProductsSchema,
    correctAverageCostSchema,
    createCategorySchema,
    createProductSchema,
    duplicateProductSchema,
    restockBatchSchema,
    restockVariantSchema,
    reverseRestockSchema,
    updateProductSchema,
    updateVariantSchema,
    type AddVariantInput,
    type AdjustStockInput,
    type BatchAdjustStockInput,
    type BulkUpdateProductsInput,
    type CorrectAverageCostInput,
    type CreateProductInput,
    type DuplicateProductInput,
    type RestockBatchInput,
    type RestockMarketRunInput,
    type RestockVariantInput,
    type ReverseRestockInput,
    type UpdateProductInput,
    type UpdateVariantInput,
} from "./validators";
import {
    allocateWaybillFee,
    calculateBatchRestockCost,
    calculateWeightedAverageCost,
} from "./wac";
import { AppError, type ErrorCode } from "@/shared/lib/errors";

export type ProductActorContext = {
    vendorId: string;
    actorUserId: string;
    role: VendorMemberRole;
};

export class ProductServiceError extends AppError {
    constructor(
        code:
            | "VALIDATION_ERROR"
            | "NOT_FOUND"
            | "FORBIDDEN"
            | "CONFLICT"
            | "INVALID_STATE",
        message: string,
    ) {
        const mappedCode: ErrorCode =
            code === "INVALID_STATE" ? "VALIDATION_ERROR" : code;
        super(mappedCode, message);
        this.name = "ProductServiceError";
    }
}

function roundToNearestKobo(value: number): number {
    const rounded = Math.round(value);
    if (!Number.isSafeInteger(rounded)) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            "The adjusted price is outside the supported range.",
        );
    }
    return rounded;
}

function adjustedPriceKobo(
    priceKobo: number,
    mode: "PERCENT" | "FIXED_KOBO",
    delta: number,
): number {
    return roundToNearestKobo(
        mode === "PERCENT"
            ? priceKobo * (1 + delta / 100)
            : priceKobo + delta,
    );
}

function adjustPriceTiers(
    tiers: (typeof productPriceTiers.$inferSelect)[],
    mode: "PERCENT" | "FIXED_KOBO",
    delta: number,
) {
    return tiers.map((tier) => ({
        ...tier,
        nextUnitPriceKobo: adjustedPriceKobo(tier.unitPriceKobo, mode, delta),
    }));
}

function slugify(value: string): string {
    const base = value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return base || "item";
}

function assertCostPrivilege(role: VendorMemberRole) {
    if (!canViewCostPrices(role)) {
        throw new ProductServiceError(
            "FORBIDDEN",
            "Only workspace owners and accountants can perform this action.",
        );
    }
}

function isVercelBlobUrl(imageUrl: string | null | undefined) {
    if (!imageUrl) return false;
    try {
        const url = new URL(imageUrl);
        return (
            url.protocol === "https:" &&
            (url.hostname === "public.blob.vercel-storage.com" ||
                url.hostname.endsWith(".public.blob.vercel-storage.com"))
        );
    } catch {
        return false;
    }
}

async function assertProductImageBelongsToVendor(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    vendorId: string,
    imageUrl: string | null | undefined,
) {
    const internalImageId = imageUrl?.match(
        /^\/api\/uploads\/product-image\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i,
    )?.[1];
    if (!internalImageId && !isVercelBlobUrl(imageUrl)) return;

    const conditions = [
        eq(productImageUploads.vendorId, vendorId),
        internalImageId
            ? eq(productImageUploads.id, internalImageId)
            : eq(productImageUploads.blobUrl, imageUrl!),
    ];
    const [upload] = await tx
        .select({ id: productImageUploads.id })
        .from(productImageUploads)
        .where(and(...conditions))
        .limit(1);
    if (!upload) {
        throw new ProductServiceError(
            "FORBIDDEN",
            "Choose a photo uploaded to this workspace.",
        );
    }
}

export async function createCategory(
    ctx: ProductActorContext,
    rawInput: { name: string },
) {
    const parsed = createCategorySchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid category name",
        );
    }

    const baseSlug = slugify(parsed.data.name);

    // Ensure slug uniqueness per vendor
    const existing = await db
        .select({ slug: categories.slug })
        .from(categories)
        .where(
            and(
                eq(categories.vendorId, ctx.vendorId),
                eq(categories.slug, baseSlug),
            ),
        )
        .limit(1);

    const slug =
        existing.length > 0
            ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`
            : baseSlug;

    const [created] = await db
        .insert(categories)
        .values({
            vendorId: ctx.vendorId,
            name: parsed.data.name,
            slug,
        })
        .returning();

    return created!;
}

export async function createProduct(
    ctx: ProductActorContext,
    rawInput: CreateProductInput,
) {
    const parsed = createProductSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid product data",
        );
    }

    const input = parsed.data;
    const supportsStock = PRODUCT_TYPE_META[input.type].supportsStock;
    const allowCost = canViewCostPrices(ctx.role);

    return db.transaction(async (tx) => {
        await assertProductImageBelongsToVendor(
            tx,
            ctx.vendorId,
            input.imageUrl,
        );

        if (input.categoryId) {
            const [cat] = await tx
                .select({ id: categories.id })
                .from(categories)
                .where(
                    and(
                        eq(categories.vendorId, ctx.vendorId),
                        eq(categories.id, input.categoryId),
                    ),
                )
                .limit(1);

            if (!cat) {
                throw new ProductServiceError("NOT_FOUND", "Category not found.");
            }
        }

        const [product] = await tx
            .insert(products)
            .values({
                vendorId: ctx.vendorId,
                categoryId: input.categoryId ?? null,
                name: input.name,
                description: input.description ?? null,
                type: input.type,
                status: input.status,
                unit: supportsStock ? (input.unit ?? null) : null,
                imageUrl: input.imageUrl ?? null,
            })
            .returning();

        const variantInputs = input.hasVariants
            ? input.variants!.map((v) => ({ ...v, isDefault: false }))
            : [
                {
                    ...input.defaultVariant!,
                    label: SYSTEM_DEFAULT_VARIANT_LABEL,
                    isDefault: true,
                },
            ];

        const createdVariants = [];

        for (const v of variantInputs) {
            const trackStock = supportsStock ? v.trackStock : false;
            const openingQty = trackStock ? v.openingStockQty : 0;
            const costPriceKobo = allowCost ? (v.costPriceKobo ?? null) : null;

            const [variant] = await tx
                .insert(productVariants)
                .values({
                    vendorId: ctx.vendorId,
                    productId: product!.id,
                    label: v.label,
                    sku: v.sku ?? null,
                    isDefault: v.isDefault,
                    sellingPriceKobo: v.sellingPriceKobo,
                    compareAtPriceKobo: v.compareAtPriceKobo ?? null,
                    costPriceKobo,
                    trackStock,
                    allowBackorder: supportsStock ? v.allowBackorder : true,
                    stockQuantity: openingQty,
                    reservedQuantity: 0,
                    lowStockThreshold: trackStock ? (v.lowStockThreshold ?? null) : null,
                })
                .returning();

            if (v.priceTiers && v.priceTiers.length > 0) {
                await tx.insert(productPriceTiers).values(
                    v.priceTiers.map((tier) => ({
                        vendorId: ctx.vendorId,
                        variantId: variant!.id,
                        minQty: tier.minQty,
                        unitPriceKobo: tier.unitPriceKobo,
                        label: tier.label ?? null,
                    })),
                );
            }

            // Opening stock NEVER debits a bank account—it records stock already on hand.
            if (trackStock && openingQty > 0) {
                await tx.insert(inventoryMovements).values({
                    vendorId: ctx.vendorId,
                    variantId: variant!.id,
                    actorUserId: ctx.actorUserId,
                    changeQty: openingQty,
                    balanceAfter: openingQty,
                    unitCostKobo: costPriceKobo,
                    reason: "OPENING_STOCK",
                    note: "Opening stock on product creation",
                });
            }

            createdVariants.push(variant!);
        }

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCT_CREATED",
            entityType: "PRODUCT",
            entityId: product!.id,
            metadata: {
                name: product!.name,
                type: product!.type,
                variantCount: createdVariants.length,
            },
        });

        return { product: product!, variants: createdVariants };
    });
}

export async function updateProduct(
    ctx: ProductActorContext,
    rawInput: UpdateProductInput,
) {
    const parsed = updateProductSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid product update",
        );
    }

    const input = parsed.data;
    const supportsStock = PRODUCT_TYPE_META[input.type].supportsStock;

    return db.transaction(async (tx) => {
        const [existing] = await tx
            .select()
            .from(products)
            .where(
                and(eq(products.vendorId, ctx.vendorId), eq(products.id, input.productId)),
            )
            .limit(1);

        if (!existing) {
            throw new ProductServiceError("NOT_FOUND", "Product not found.");
        }

        await assertProductImageBelongsToVendor(
            tx,
            ctx.vendorId,
            input.imageUrl,
        );

        if (input.categoryId) {
            const [cat] = await tx
                .select({ id: categories.id })
                .from(categories)
                .where(
                    and(
                        eq(categories.vendorId, ctx.vendorId),
                        eq(categories.id, input.categoryId),
                    ),
                )
                .limit(1);

            if (!cat) {
                throw new ProductServiceError("NOT_FOUND", "Category not found.");
            }
        }

        const [updated] = await tx
            .update(products)
            .set({
                name: input.name,
                description: input.description ?? null,
                categoryId: input.categoryId ?? null,
                type: input.type,
                status: input.status,
                unit: supportsStock ? (input.unit ?? null) : null,
                imageUrl: input.imageUrl ?? null,
            })
            .where(
                and(eq(products.vendorId, ctx.vendorId), eq(products.id, input.productId)),
            )
            .returning();

        if (!supportsStock) {
            await tx
                .update(productVariants)
                .set({ trackStock: false, lowStockThreshold: null })
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.productId, input.productId),
                    ),
                );
        }

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCT_UPDATED",
            entityType: "PRODUCT",
            entityId: updated!.id,
            metadata: {
                previousStatus: existing.status,
                newStatus: updated!.status,
            },
        });

        return updated!;
    });
}

export async function archiveProduct(
    ctx: ProductActorContext,
    rawProductId: string,
) {
    const parsed = duplicateProductSchema.safeParse({ productId: rawProductId });
    if (!parsed.success) {
        throw new ProductServiceError("VALIDATION_ERROR", "Invalid item.");
    }

    return db.transaction(async (tx) => {
        const [product] = await tx
            .select()
            .from(products)
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, parsed.data.productId),
                ),
            )
            .for("update")
            .limit(1);
        if (!product) {
            throw new ProductServiceError("NOT_FOUND", "Item not found.");
        }
        if (product.status === "ARCHIVED") return product;

        const [updated] = await tx
            .update(products)
            .set({ status: "ARCHIVED" })
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, product.id),
                ),
            )
            .returning();
        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCT_ARCHIVED",
            entityType: "PRODUCT",
            entityId: product.id,
            metadata: { name: product.name, previousStatus: product.status },
        });
        return updated!;
    });
}

export async function restoreProduct(
    ctx: ProductActorContext,
    rawProductId: string,
) {
    const parsed = duplicateProductSchema.safeParse({ productId: rawProductId });
    if (!parsed.success) {
        throw new ProductServiceError("VALIDATION_ERROR", "Invalid item.");
    }

    return db.transaction(async (tx) => {
        const [product] = await tx
            .select()
            .from(products)
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, parsed.data.productId),
                ),
            )
            .for("update")
            .limit(1);
        if (!product) {
            throw new ProductServiceError("NOT_FOUND", "Item not found.");
        }
        if (product.status !== "ARCHIVED") return product;

        const [archiveLog] = await tx
            .select({ metadata: auditLogs.metadata })
            .from(auditLogs)
            .where(
                and(
                    eq(auditLogs.vendorId, ctx.vendorId),
                    eq(auditLogs.entityType, "PRODUCT"),
                    eq(auditLogs.entityId, product.id),
                    eq(auditLogs.action, "PRODUCT_ARCHIVED"),
                ),
            )
            .orderBy(desc(auditLogs.createdAt))
            .limit(1);
        const previousStatus =
            archiveLog?.metadata?.previousStatus === "DRAFT" ? "DRAFT" : "ACTIVE";
        const [updated] = await tx
            .update(products)
            .set({ status: previousStatus })
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, product.id),
                ),
            )
            .returning();
        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCT_RESTORED",
            entityType: "PRODUCT",
            entityId: product.id,
            metadata: { name: product.name, restoredStatus: previousStatus },
        });
        return updated!;
    });
}

export async function deleteProduct(
    ctx: ProductActorContext,
    rawProductId: string,
    canRemoveBlobPhoto: boolean,
) {
    if (ctx.role !== "OWNER") {
        throw new ProductServiceError(
            "FORBIDDEN",
            "Only the workspace owner can permanently delete an item.",
        );
    }
    const parsed = duplicateProductSchema.safeParse({ productId: rawProductId });
    if (!parsed.success) {
        throw new ProductServiceError("VALIDATION_ERROR", "Invalid item.");
    }

    return db.transaction(async (tx) => {
        const [product] = await tx
            .select()
            .from(products)
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, parsed.data.productId),
                ),
            )
            .for("update")
            .limit(1);
        if (!product) {
            throw new ProductServiceError("NOT_FOUND", "Item not found.");
        }

        const internalImageId = product.imageUrl?.match(
            /^\/api\/uploads\/product-image\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i,
        )?.[1];
        const [existingImageUpload] = product.imageUrl
            ? await tx
                  .select({
                      id: productImageUploads.id,
                      blobUrl: productImageUploads.blobUrl,
                  })
                  .from(productImageUploads)
                  .where(
                      and(
                          eq(productImageUploads.vendorId, ctx.vendorId),
                          internalImageId
                              ? eq(productImageUploads.id, internalImageId)
                              : eq(productImageUploads.blobUrl, product.imageUrl),
                      ),
                  )
                  .limit(1)
            : [];
        const variants = await tx
            .select({ id: productVariants.id })
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.productId, product.id),
                ),
            )
            .for("update");
        const variantIds = variants.map((variant) => variant.id);
        const movements =
            variantIds.length > 0
                ? await tx
                      .select({
                          id: inventoryMovements.id,
                          reason: inventoryMovements.reason,
                          billId: inventoryMovements.billId,
                          ledgerEntryId: inventoryMovements.ledgerEntryId,
                          orderId: inventoryMovements.orderId,
                          reversedMovementId:
                              inventoryMovements.reversedMovementId,
                      })
                      .from(inventoryMovements)
                      .where(
                          and(
                              eq(inventoryMovements.vendorId, ctx.vendorId),
                              inArray(inventoryMovements.variantId, variantIds),
                          ),
                      )
                      .for("update")
                : [];
        const hasLinkedHistory = movements.some(
            (movement) =>
                movement.reason !== "OPENING_STOCK" ||
                movement.billId !== null ||
                movement.ledgerEntryId !== null ||
                movement.orderId !== null ||
                movement.reversedMovementId !== null,
        );
        const [orderItem] =
            variantIds.length > 0
                ? await tx
                      .select({ id: orderItems.id })
                      .from(orderItems)
                      .where(
                          and(
                              eq(orderItems.vendorId, ctx.vendorId),
                              inArray(orderItems.variantId, variantIds),
                          ),
                      )
                      .limit(1)
                : [];
        const [productLedgerEntry] = await tx
            .select({ id: ledgerEntries.id })
            .from(ledgerEntries)
            .where(
                and(
                    eq(ledgerEntries.vendorId, ctx.vendorId),
                    eq(ledgerEntries.productId, product.id),
                ),
            )
            .limit(1);

        if (hasLinkedHistory || orderItem || productLedgerEntry) {
            throw new ProductServiceError(
                "CONFLICT",
                "This item has stock or sales history, so it can't be deleted permanently. Archive it to hide it from your shop while keeping your records accurate.",
            );
        }
        if (existingImageUpload?.blobUrl && !canRemoveBlobPhoto) {
            throw new AppError(
                "EXTERNAL_SERVICE_ERROR",
                "Photo storage is not configured, so this item cannot be permanently deleted right now.",
            );
        }

        if (movements.length > 0) {
            await tx
                .delete(inventoryMovements)
                .where(
                    and(
                        eq(inventoryMovements.vendorId, ctx.vendorId),
                        inArray(
                            inventoryMovements.id,
                            movements.map((movement) => movement.id),
                        ),
                    ),
                );
        }

        if (variantIds.length > 0) {
            await tx
                .delete(productPriceTiers)
                .where(
                    and(
                        eq(productPriceTiers.vendorId, ctx.vendorId),
                        inArray(productPriceTiers.variantId, variantIds),
                    ),
                );
            await tx
                .delete(productVariants)
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        inArray(productVariants.id, variantIds),
                    ),
                );
        }

        let blobUrl: string | null = null;
        if (product.imageUrl) {
            const [otherProductReference] = await tx
                .select({ id: products.id })
                .from(products)
                .where(
                    and(
                        eq(products.imageUrl, product.imageUrl),
                        ne(products.id, product.id),
                    ),
                )
                .limit(1);
            if (!otherProductReference) {
                if (existingImageUpload) {
                    blobUrl = existingImageUpload.blobUrl;
                    await tx
                        .delete(productImageUploads)
                        .where(eq(productImageUploads.id, existingImageUpload.id));
                }
            }
        }

        await tx
            .delete(entityTags)
            .where(
                and(
                    eq(entityTags.vendorId, ctx.vendorId),
                    eq(entityTags.entityType, "PRODUCT"),
                    eq(entityTags.entityId, product.id),
                ),
            );
        await tx
            .delete(products)
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, product.id),
                ),
            );
        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCT_DELETED",
            entityType: "PRODUCT",
            entityId: product.id,
            metadata: {
                name: product.name,
                removedOpeningMovements: movements.length,
            },
        });

        return { productName: product.name, blobUrl };
    });
}

/**
 * Adds a new variant to an existing product.
 * If the product was previously a simple product (1 hidden default variant),
 * promotes that default variant in-place so its stock, WAC, and order history stay intact.
 */
export async function addVariant(
    ctx: ProductActorContext,
    rawInput: AddVariantInput,
) {
    const parsed = addVariantSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid variant data",
        );
    }

    const input = parsed.data;
    const allowCost = canViewCostPrices(ctx.role);

    return db.transaction(async (tx) => {
        const [product] = await tx
            .select()
            .from(products)
            .where(
                and(eq(products.vendorId, ctx.vendorId), eq(products.id, input.productId)),
            )
            .limit(1);

        if (!product) {
            throw new ProductServiceError("NOT_FOUND", "Product not found.");
        }

        const supportsStock = PRODUCT_TYPE_META[product.type].supportsStock;

        // Promote existing hidden default variant in-place if present
        const [defaultVariant] = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.productId, product.id),
                    eq(productVariants.isDefault, true),
                ),
            )
            .limit(1);

        if (defaultVariant) {
            await tx
                .update(productVariants)
                .set({
                    isDefault: false,
                    label: input.renameDefaultVariantTo ?? defaultVariant.label,
                })
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.id, defaultVariant.id),
                    ),
                );
        }

        const trackStock = supportsStock ? input.trackStock : false;
        const openingQty = trackStock ? input.openingStockQty : 0;
        const costPriceKobo = allowCost ? (input.costPriceKobo ?? null) : null;

        const [created] = await tx
            .insert(productVariants)
            .values({
                vendorId: ctx.vendorId,
                productId: product.id,
                label: input.label,
                sku: input.sku ?? null,
                isDefault: false,
                sellingPriceKobo: input.sellingPriceKobo,
                compareAtPriceKobo: input.compareAtPriceKobo ?? null,
                costPriceKobo,
                trackStock,
                allowBackorder: supportsStock ? input.allowBackorder : true,
                stockQuantity: openingQty,
                reservedQuantity: 0,
                lowStockThreshold: trackStock ? (input.lowStockThreshold ?? null) : null,
            })
            .returning();

        if (input.priceTiers && input.priceTiers.length > 0) {
            await tx.insert(productPriceTiers).values(
                input.priceTiers.map((tier) => ({
                    vendorId: ctx.vendorId,
                    variantId: created!.id,
                    minQty: tier.minQty,
                    unitPriceKobo: tier.unitPriceKobo,
                    label: tier.label ?? null,
                })),
            );
        }

        if (trackStock && openingQty > 0) {
            await tx.insert(inventoryMovements).values({
                vendorId: ctx.vendorId,
                variantId: created!.id,
                actorUserId: ctx.actorUserId,
                changeQty: openingQty,
                balanceAfter: openingQty,
                unitCostKobo: costPriceKobo,
                reason: "OPENING_STOCK",
                note: "Opening stock on variant creation",
            });
        }

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "VARIANT_ADDED",
            entityType: "VARIANT",
            entityId: created!.id,
            metadata: { productId: product.id, label: created!.label },
        });

        return created!;
    });
}

export async function updateVariant(
    ctx: ProductActorContext,
    rawInput: UpdateVariantInput,
) {
    const parsed = updateVariantSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid variant update",
        );
    }

    const input = parsed.data;

    return db.transaction(async (tx) => {
        const [existing] = await tx
            .select({
                variant: productVariants,
                productType: products.type,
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
                    eq(productVariants.id, input.variantId),
                ),
            )
            .limit(1);

        if (!existing) {
            throw new ProductServiceError("NOT_FOUND", "Variant not found.");
        }

        if (existing.variant.isActive && !input.isActive) {
            await tx
                .select({ id: products.id })
                .from(products)
                .where(
                    and(
                        eq(products.vendorId, ctx.vendorId),
                        eq(products.id, existing.variant.productId),
                    ),
                )
                .for("update");

            const activeVariants = await tx
                .select({ id: productVariants.id })
                .from(productVariants)
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.productId, existing.variant.productId),
                        eq(productVariants.isActive, true),
                    ),
                );

            if (
                activeVariants.length === 1 &&
                activeVariants[0]!.id === existing.variant.id
            ) {
                throw new ProductServiceError(
                    "INVALID_STATE",
                    "A product must have at least one active option.",
                );
            }
        }

        const supportsStock = PRODUCT_TYPE_META[existing.productType].supportsStock;
        const trackStock = supportsStock ? input.trackStock : false;
        if (
            trackStock &&
            (!Number.isSafeInteger(
                Math.max(0, existing.variant.stockQuantity) *
                    input.sellingPriceKobo,
            ) ||
                (existing.variant.costPriceKobo !== null &&
                    !Number.isSafeInteger(
                        Math.max(0, existing.variant.stockQuantity) *
                            existing.variant.costPriceKobo,
                    )))
        ) {
            throw new ProductServiceError(
                "VALIDATION_ERROR",
                "Shelf value is above the supported range.",
            );
        }

        const [updated] = await tx
            .update(productVariants)
            .set({
                label: input.label,
                sku: input.sku ?? null,
                sellingPriceKobo: input.sellingPriceKobo,
                compareAtPriceKobo: input.compareAtPriceKobo ?? null,
                trackStock,
                allowBackorder: supportsStock ? input.allowBackorder : true,
                lowStockThreshold: trackStock ? (input.lowStockThreshold ?? null) : null,
                isActive: input.isActive,
            })
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, input.variantId),
                ),
            )
            .returning();

        if (input.priceTiers !== undefined) {
            await tx
                .delete(productPriceTiers)
                .where(
                    and(
                        eq(productPriceTiers.vendorId, ctx.vendorId),
                        eq(productPriceTiers.variantId, input.variantId),
                    ),
                );

            if (input.priceTiers.length > 0) {
                await tx.insert(productPriceTiers).values(
                    input.priceTiers.map((tier) => ({
                        vendorId: ctx.vendorId,
                        variantId: input.variantId,
                        minQty: tier.minQty,
                        unitPriceKobo: tier.unitPriceKobo,
                        label: tier.label ?? null,
                    })),
                );
            }
        }

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "VARIANT_UPDATED",
            entityType: "VARIANT",
            entityId: updated!.id,
            metadata: {
                sellingPriceKobo: updated!.sellingPriceKobo,
                trackStock: updated!.trackStock,
            },
        });

        return updated!;
    });
}

/**
 * Records a stock restock with row-level locking, landed-cost WAC math,
 * and optional bank debit / supplier bill creation (full, partial, or credit).
 */
async function recordRestockMarketRun(
    ctx: ProductActorContext,
    input: RestockMarketRunInput,
) {
    const rawLines = input.stops.flatMap((stop, stopIndex) =>
        stop.items.map((item) => ({
            ...item,
            stopIndex,
            goodsCostKobo:
                item.costInputMode === "UNIT_COST"
                    ? item.quantity * item.amountKobo
                    : item.amountKobo,
        })),
    );
    const waybillAllocations = allocateWaybillFee(
        rawLines.map((line) => ({
            goodsCostKobo: line.goodsCostKobo,
            quantity: line.quantity,
        })),
        input.waybill.amountKobo,
    );
    const computedLines = rawLines.map((line, index) => {
        const batchCost = calculateBatchRestockCost({
            quantity: line.quantity,
            costInputMode: line.costInputMode,
            amountKobo: line.amountKobo,
            waybillFeeKobo: waybillAllocations[index]!,
        });
        return { ...line, batchCost };
    });
    const grandTotalLandedCostKobo = computedLines.reduce(
        (sum, line) => sum + line.batchCost.totalLandedCostKobo,
        0,
    );
    const sortedVariantIds = [
        ...new Set(computedLines.map((line) => line.variantId)),
    ].sort();
    const occurredAt = input.occurredAt ?? new Date();

    return db.transaction(async (tx) => {
        const lockedVariants = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    inArray(productVariants.id, sortedVariantIds),
                ),
            )
            .orderBy(asc(productVariants.id))
            .for("update");

        if (lockedVariants.length !== sortedVariantIds.length) {
            throw new ProductServiceError(
                "NOT_FOUND",
                "One or more selected product options could not be found.",
            );
        }

        const untracked = lockedVariants.find((variant) => !variant.trackStock);
        if (untracked) {
            throw new ProductServiceError(
                "INVALID_STATE",
                `Inventory tracking is turned off for "${untracked.label}". Enable stock tracking first.`,
            );
        }

        const lockedVariantById = new Map(
            lockedVariants.map((variant) => [variant.id, variant]),
        );
        const billIdsByStop: (string | null)[] = [];
        const ledgerEntryIdsByStop: string[][] = [];
        const ledgerEntryIds: string[] = [];

        for (const [stopIndex, stop] of input.stops.entries()) {
            const stopLines = computedLines.filter(
                (line) => line.stopIndex === stopIndex,
            );
            const stopGoodsCost = stopLines.reduce(
                (sum, line) => sum + line.goodsCostKobo,
                0,
            );
            const stopWaybillCost = stopLines.reduce(
                (sum, line) => sum + line.batchCost.waybillFeeKobo,
                0,
            );
            const stopPayable =
                stopGoodsCost +
                (input.waybill.paymentMode === "INCLUDED_WITH_SUPPLIER"
                    ? stopWaybillCost
                    : 0);
            const paidKobo = stop.payments.reduce(
                (sum, payment) => sum + payment.amountKobo,
                0,
            );
            const stopProductIds = [
                ...new Set(
                    stopLines.map(
                        (line) => lockedVariantById.get(line.variantId)!.productId,
                    ),
                ),
            ];
            const unpaidKobo =
                stop.fundingMode === "RECORD_PAYMENT"
                    ? stopPayable - paidKobo
                    : 0;
            let supplierId: string | null = null;

            if (
                stop.fundingMode === "RECORD_PAYMENT" &&
                (stop.supplierId || stop.newSupplierName)
            ) {
                if (stop.supplierId) {
                    const [supplier] = await tx
                        .select({ id: suppliers.id })
                        .from(suppliers)
                        .where(
                            and(
                                eq(suppliers.vendorId, ctx.vendorId),
                                eq(suppliers.id, stop.supplierId),
                            ),
                        )
                        .limit(1);
                    if (!supplier) {
                        throw new ProductServiceError(
                            "NOT_FOUND",
                            "Supplier not found.",
                        );
                    }
                    supplierId = supplier.id;
                } else if (stop.newSupplierName) {
                    const baseSlug = slugify(stop.newSupplierName);
                    const existingSlug = await tx
                        .select({ id: suppliers.id })
                        .from(suppliers)
                        .where(
                            and(
                                eq(suppliers.vendorId, ctx.vendorId),
                                eq(suppliers.slug, baseSlug),
                            ),
                        )
                        .limit(1);
                    const [supplier] = await tx
                        .insert(suppliers)
                        .values({
                            vendorId: ctx.vendorId,
                            name: stop.newSupplierName,
                            slug:
                                existingSlug.length > 0
                                    ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`
                                    : baseSlug,
                        })
                        .returning();
                    supplierId = supplier!.id;
                }
            }

            let billId: string | null = null;
            if (unpaidKobo > 0) {
                if (!supplierId) {
                    throw new ProductServiceError(
                        "VALIDATION_ERROR",
                        "A supplier is required for unpaid restock balances.",
                    );
                }
                const totalUnits = stopLines.reduce(
                    (sum, line) => sum + line.quantity,
                    0,
                );
                const [bill] = await tx
                    .insert(bills)
                    .values({
                        vendorId: ctx.vendorId,
                        supplierId,
                        billType: "INVENTORY_RESTOCK",
                        title: `Market stop ${stopIndex + 1} (${stopLines.length} items, ×${totalUnits})`,
                        totalKobo: stopPayable,
                        amountPaidKobo: paidKobo,
                        status: paidKobo > 0 ? "PART_PAID" : "UNPAID",
                        incurredAt: occurredAt,
                        dueDate: stop.dueDate ?? null,
                        note: stop.note ?? null,
                    })
                    .returning();
                billId = bill!.id;
            }
            billIdsByStop.push(billId);
            const stopLedgerEntryIds: string[] = [];

            for (const payment of stop.payments) {
                const [account] = await tx
                    .select({ id: financialAccounts.id })
                    .from(financialAccounts)
                    .where(
                        and(
                            eq(financialAccounts.vendorId, ctx.vendorId),
                            eq(financialAccounts.id, payment.accountId),
                            eq(financialAccounts.isActive, true),
                        ),
                    )
                    .limit(1);
                if (!account) {
                    throw new ProductServiceError(
                        "NOT_FOUND",
                        "Selected financial account not found.",
                    );
                }
                const [ledger] = await tx
                    .insert(ledgerEntries)
                    .values({
                        vendorId: ctx.vendorId,
                        accountId: account.id,
                        direction: "OUT",
                        entryType: "INVENTORY_RESTOCK",
                        amountKobo: payment.amountKobo,
                        billId,
                        supplierId,
                        productId:
                            stopProductIds.length === 1
                                ? stopProductIds[0]!
                                : null,
                        note: stop.note ?? `Market stop ${stopIndex + 1} restock`,
                        occurredAt,
                        actorUserId: ctx.actorUserId,
                    })
                    .returning();
                ledgerEntryIds.push(ledger!.id);
                stopLedgerEntryIds.push(ledger!.id);
            }
            ledgerEntryIdsByStop.push(stopLedgerEntryIds);
        }

        let waybillLedgerEntryId: string | null = null;
        if (
            input.waybill.paymentMode === "PAID_SEPARATELY" &&
            input.waybill.amountKobo > 0
        ) {
            const [account] = await tx
                .select({ id: financialAccounts.id })
                .from(financialAccounts)
                .where(
                    and(
                        eq(financialAccounts.vendorId, ctx.vendorId),
                        eq(financialAccounts.id, input.waybill.accountId!),
                        eq(financialAccounts.isActive, true),
                    ),
                )
                .limit(1);
            if (!account) {
                throw new ProductServiceError(
                    "NOT_FOUND",
                    "Selected waybill account not found.",
                );
            }
            const [ledger] = await tx
                .insert(ledgerEntries)
                .values({
                    vendorId: ctx.vendorId,
                    accountId: account.id,
                    direction: "OUT",
                    entryType: "INVENTORY_RESTOCK",
                    amountKobo: input.waybill.amountKobo,
                    note: "Restock waybill",
                    occurredAt,
                    actorUserId: ctx.actorUserId,
                })
                .returning();
            ledgerEntryIds.push(ledger!.id);
            waybillLedgerEntryId = ledger!.id;
        }

        const variantById = new Map(
            lockedVariants.map((variant) => [variant.id, variant]),
        );
        const latestVariantById = new Map(variantById);
        const lines: {
            movement: typeof inventoryMovements.$inferSelect;
            wac: ReturnType<typeof calculateWeightedAverageCost>;
            batchCost: ReturnType<typeof calculateBatchRestockCost>;
        }[] = [];
        const movements: (typeof inventoryMovements.$inferSelect)[] = [];

        for (const line of computedLines) {
            const variant = latestVariantById.get(line.variantId)!;
            const wac = calculateWeightedAverageCost({
                currentQty: variant.stockQuantity,
                currentUnitCostKobo: variant.costPriceKobo,
                addedQty: line.quantity,
                incomingUnitCostKobo: line.batchCost.incomingUnitCostKobo,
            });
            const [updatedVariant] = await tx
                .update(productVariants)
                .set({
                    stockQuantity: wac.newQty,
                    costPriceKobo: wac.newUnitCostKobo,
                })
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.id, variant.id),
                    ),
                )
                .returning();
            const [movement] = await tx
                .insert(inventoryMovements)
                .values({
                    vendorId: ctx.vendorId,
                    variantId: variant.id,
                    ledgerEntryId:
                        waybillLedgerEntryId ??
                        ledgerEntryIdsByStop[line.stopIndex]?.[0] ??
                        null,
                    billId: billIdsByStop[line.stopIndex] ?? null,
                    actorUserId: ctx.actorUserId,
                    changeQty: line.quantity,
                    balanceAfter: wac.newQty,
                    unitCostKobo: line.batchCost.incomingUnitCostKobo,
                    reason: "RESTOCK",
                    note: input.stops[line.stopIndex]!.note ?? null,
                })
                .returning();

            await tx.insert(auditLogs).values({
                vendorId: ctx.vendorId,
                actorUserId: ctx.actorUserId,
                action: "VARIANT_RESTOCKED",
                entityType: "VARIANT",
                entityId: variant.id,
                metadata: {
                    movementId: movement!.id,
                    batchRestock: computedLines.length > 1,
                    previousStockQuantity: variant.stockQuantity,
                    newStockQuantity: wac.newQty,
                    previousCostPriceKobo: variant.costPriceKobo,
                    newCostPriceKobo: wac.newUnitCostKobo,
                    allocatedWaybillFeeKobo: line.batchCost.waybillFeeKobo,
                    totalLandedCostKobo: line.batchCost.totalLandedCostKobo,
                    occurredAt: occurredAt.toISOString(),
                    ledgerEntryId:
                        waybillLedgerEntryId ??
                        ledgerEntryIdsByStop[line.stopIndex]?.[0] ??
                        null,
                    ledgerEntryIds: [
                        ...(ledgerEntryIdsByStop[line.stopIndex] ?? []),
                        ...(waybillLedgerEntryId ? [waybillLedgerEntryId] : []),
                    ],
                    billId: billIdsByStop[line.stopIndex] ?? null,
                },
            });

            latestVariantById.set(line.variantId, updatedVariant!);
            movements.push(movement!);
            lines.push({ movement: movement!, wac, batchCost: line.batchCost });
        }

        return {
            updatedVariants: [...latestVariantById.values()],
            movements,
            lines,
            grandTotalLandedCostKobo,
            billIds: billIdsByStop.filter((billId): billId is string => billId !== null),
            ledgerEntryIds,
        };
    });
}

export async function restockVariant(
    ctx: ProductActorContext,
    rawInput: RestockVariantInput,
) {
    assertCostPrivilege(ctx.role);

    const parsed = restockVariantSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid restock details",
        );
    }

    const data = parsed.data;
    const isLegacyInput = !("stops" in data);
    const legacyCost = isLegacyInput
        ? calculateBatchRestockCost({
              quantity: data.quantity,
              costInputMode: data.costInputMode,
              amountKobo: data.amountKobo,
              waybillFeeKobo: data.waybillFeeKobo,
          })
        : null;
    const legacyPaidKobo =
        isLegacyInput && data.fundingMode === "RECORD_PAYMENT"
            ? data.amountPaidNowKobo ?? legacyCost!.totalLandedCostKobo
            : 0;
    const input: RestockMarketRunInput = isLegacyInput
        ? {
              stops: [
                  {
                      items: [
                          {
                              variantId: data.variantId,
                              quantity: data.quantity,
                              costInputMode: data.costInputMode,
                              amountKobo: data.amountKobo,
                          },
                      ],
                      fundingMode: data.fundingMode,
                      payments:
                          legacyPaidKobo > 0
                              ? [
                                    {
                                        accountId: data.accountId!,
                                        amountKobo: legacyPaidKobo,
                                    },
                                ]
                              : [],
                      supplierId: data.supplierId,
                      newSupplierName: data.newSupplierName,
                      dueDate: data.dueDate,
                      note: data.note,
                  },
              ],
              waybill: {
                  amountKobo: data.waybillFeeKobo,
                  paymentMode:
                      data.fundingMode === "RECORD_PAYMENT"
                          ? "INCLUDED_WITH_SUPPLIER"
                          : "ALREADY_OWNED",
              },
              occurredAt: data.occurredAt,
          }
        : data;

    const result = await recordRestockMarketRun(ctx, input);
    const line = result.lines[0]!;
    return {
        ...result,
        variant: result.updatedVariants[0]!,
        movement: line.movement,
        wac: line.wac,
        batchCost: line.batchCost,
    };
}

/**
 * Adjusts stock via either signed delta or physical shelf count ("Set Actual Count").
 * Preserves current WAC and snapshots current unitCostKobo on the movement for write-off P&L.
 */
export async function adjustStock(
    ctx: ProductActorContext,
    rawInput: AdjustStockInput,
) {
    const parsed = adjustStockSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid stock adjustment",
        );
    }

    const input = parsed.data;
    const reasonMeta = MOVEMENT_REASON_META[input.reason];

    return db.transaction(async (tx) => {
        const [variant] = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, input.variantId),
                ),
            )
            .for("update");

        if (!variant) {
            throw new ProductServiceError("NOT_FOUND", "Variant not found.");
        }

        if (!variant.trackStock) {
            throw new ProductServiceError(
                "INVALID_STATE",
                "Inventory tracking is turned off for this item.",
            );
        }

        const changeQty =
            input.mode === "SET_COUNT"
                ? input.quantity - variant.stockQuantity
                : input.quantity;

        if (changeQty === 0) {
            throw new ProductServiceError(
                "VALIDATION_ERROR",
                "Stock count is already at that quantity.",
            );
        }

        if (reasonMeta.direction === "IN" && changeQty < 0) {
            throw new ProductServiceError(
                "VALIDATION_ERROR",
                `${reasonMeta.label} can only increase stock.`,
            );
        }

        if (reasonMeta.direction === "OUT" && changeQty > 0) {
            throw new ProductServiceError(
                "VALIDATION_ERROR",
                `${reasonMeta.label} can only reduce stock.`,
            );
        }

        const balanceAfter = variant.stockQuantity + changeQty;
        const warning =
            balanceAfter < variant.reservedQuantity
                ? "The new shelf quantity is below the reserved quantity; some existing orders may not be fulfillable."
                : null;

        const [updatedVariant] = await tx
            .update(productVariants)
            .set({ stockQuantity: balanceAfter })
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, variant.id),
                ),
            )
            .returning();

        const [movement] = await tx
            .insert(inventoryMovements)
            .values({
                vendorId: ctx.vendorId,
                variantId: variant.id,
                actorUserId: ctx.actorUserId,
                changeQty,
                balanceAfter,
                unitCostKobo: variant.costPriceKobo,
                reason: input.reason,
                note: input.note ?? null,
            })
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "STOCK_ADJUSTED",
            entityType: "VARIANT",
            entityId: variant.id,
            metadata: {
                movementId: movement!.id,
                reason: input.reason,
                previousStockQuantity: variant.stockQuantity,
                newStockQuantity: balanceAfter,
                changeQty,
            },
        });

        return { variant: updatedVariant!, movement: movement!, warning };
    });
}

/**
 * Reverses a mistaken restock: posts a compensating stock movement,
 * reverses any linked ledger debit, cancels an untouched supplier bill,
 * and restores prior WAC if no subsequent movements occurred.
 */
export async function reverseRestock(
    ctx: ProductActorContext,
    rawInput: ReverseRestockInput,
) {
    assertCostPrivilege(ctx.role);

    const parsed = reverseRestockSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid reversal request",
        );
    }

    const input = parsed.data;

    return db.transaction(async (tx) => {
        const [orig] = await tx
            .select()
            .from(inventoryMovements)
            .where(
                and(
                    eq(inventoryMovements.vendorId, ctx.vendorId),
                    eq(inventoryMovements.id, input.movementId),
                ),
            )
            .for("update");

        if (!orig) {
            throw new ProductServiceError("NOT_FOUND", "Stock movement not found.");
        }

        if (orig.reason !== "RESTOCK") {
            throw new ProductServiceError(
                "INVALID_STATE",
                "Only restock entries can be reversed.",
            );
        }

        const [existingReversal] = await tx
            .select({ id: inventoryMovements.id })
            .from(inventoryMovements)
            .where(
                and(
                    eq(inventoryMovements.vendorId, ctx.vendorId),
                    eq(inventoryMovements.reversedMovementId, orig.id),
                ),
            )
            .limit(1);

        if (existingReversal) {
            throw new ProductServiceError(
                "CONFLICT",
                "This restock has already been reversed.",
            );
        }

        if (orig.billId || orig.ledgerEntryId) {
            const siblingMovements = await tx
                .select({ id: inventoryMovements.id })
                .from(inventoryMovements)
                .where(
                    and(
                        eq(inventoryMovements.vendorId, ctx.vendorId),
                        ne(inventoryMovements.id, orig.id),
                        orig.billId
                            ? eq(inventoryMovements.billId, orig.billId)
                            : eq(inventoryMovements.ledgerEntryId, orig.ledgerEntryId!),
                    ),
                )
                .limit(1);

            if (siblingMovements.length > 0) {
                throw new ProductServiceError(
                    "INVALID_STATE",
                    "This restock is part of a multi-item market run linked to a shared payment/bill. Adjust the shelf count instead.",
                );
            }
        }

        const [variant] = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, orig.variantId),
                ),
            )
            .for("update");

        if (!variant) {
            throw new ProductServiceError("NOT_FOUND", "Variant not found.");
        }

        const restockAudits = await tx
            .select({ metadata: auditLogs.metadata })
            .from(auditLogs)
            .where(
                and(
                    eq(auditLogs.vendorId, ctx.vendorId),
                    eq(auditLogs.entityType, "VARIANT"),
                    eq(auditLogs.entityId, variant.id),
                    eq(auditLogs.action, "VARIANT_RESTOCKED"),
                    sql`${auditLogs.metadata}->>'movementId' = ${orig.id}`,
                ),
            )
            .limit(1);
        const [originalRestockAudit] = restockAudits;
        const metadataLedgerIds = originalRestockAudit?.metadata?.ledgerEntryIds;
        const originalLedgerIds = new Set<string>(
            Array.isArray(metadataLedgerIds)
                ? metadataLedgerIds.filter(
                      (id): id is string => typeof id === "string",
                  )
                : [],
        );
        if (orig.ledgerEntryId) originalLedgerIds.add(orig.ledgerEntryId);

        if (orig.billId) {
            const billPaymentQuery = tx
                .select({ id: ledgerEntries.id })
                .from(ledgerEntries)
                .where(
                    and(
                        eq(ledgerEntries.vendorId, ctx.vendorId),
                        eq(ledgerEntries.billId, orig.billId),
                        eq(ledgerEntries.direction, "OUT"),
                        isNull(ledgerEntries.reversedEntryId),
                        originalLedgerIds.size > 0
                            ? notInArray(
                                  ledgerEntries.id,
                                  [...originalLedgerIds],
                              )
                            : sql`true`,
                    ),
                )
                .limit(1);
            const [laterBillPayment] = await billPaymentQuery;

            if (laterBillPayment) {
                throw new ProductServiceError(
                    "INVALID_STATE",
                    "This supplier bill has later payments. Reverse or adjust those payments before reversing the restock.",
                );
            }
        }

        const linkedLedgerEntries =
            originalLedgerIds.size > 0
                ? await tx
                      .select()
                      .from(ledgerEntries)
                      .where(
                          and(
                              eq(ledgerEntries.vendorId, ctx.vendorId),
                              inArray(ledgerEntries.id, [...originalLedgerIds]),
                          ),
                      )
                : [];

        let reversalLedgerId: string | null = null;
        for (const origLedger of linkedLedgerEntries) {
            const [revLedger] = await tx
                .insert(ledgerEntries)
                .values({
                    vendorId: ctx.vendorId,
                    accountId: origLedger.accountId,
                    direction: origLedger.direction === "OUT" ? "IN" : "OUT",
                    entryType: origLedger.entryType,
                    amountKobo: origLedger.amountKobo,
                    billId: origLedger.billId,
                    supplierId: origLedger.supplierId,
                    productId: origLedger.productId,
                    reversedEntryId: origLedger.id,
                    note: `Reversal: ${input.reasonNote}`,
                    occurredAt: new Date(),
                    actorUserId: ctx.actorUserId,
                })
                .returning();

            reversalLedgerId ??= revLedger!.id;
        }

        // Cancel linked supplier bill if present and still open
        if (orig.billId) {
            await tx
                .update(bills)
                .set({
                    status: "CANCELLED",
                    note: `Cancelled via restock reversal: ${input.reasonNote}`,
                })
                .where(
                    and(
                        eq(bills.vendorId, ctx.vendorId),
                        eq(bills.id, orig.billId),
                    ),
                );
        }

        // Check if any movements happened after this restock
        const subsequentMovements = await tx
            .select({ id: inventoryMovements.id })
            .from(inventoryMovements)
            .where(
                and(
                    eq(inventoryMovements.vendorId, ctx.vendorId),
                    eq(inventoryMovements.variantId, variant.id),
                    ne(inventoryMovements.id, orig.id),
                    sql`${inventoryMovements.createdAt} > (
                SELECT created_at
                FROM inventory_movements
                WHERE vendor_id = ${ctx.vendorId} AND id = ${orig.id}
            )`,
                ),
            )
            .limit(1);

        let nextCostPriceKobo = variant.costPriceKobo;
        let needsCostReview = subsequentMovements.length > 0;

        if (!needsCostReview) {
            // Look up previousCostPriceKobo from the original restock audit log
            const recentAudits = await tx
                .select({ metadata: auditLogs.metadata })
                .from(auditLogs)
                .where(
                    and(
                        eq(auditLogs.vendorId, ctx.vendorId),
                        eq(auditLogs.entityType, "VARIANT"),
                        eq(auditLogs.entityId, variant.id),
                        eq(auditLogs.action, "VARIANT_RESTOCKED"),
                    ),
                )
                .orderBy(desc(auditLogs.createdAt))
                .limit(10);

            const matchingAudit = recentAudits.find(
                (a) => a.metadata?.movementId === orig.id,
            );

            if (matchingAudit && "previousCostPriceKobo" in (matchingAudit.metadata ?? {})) {
                const prev = matchingAudit.metadata!.previousCostPriceKobo;
                nextCostPriceKobo = typeof prev === "number" ? prev : null;
            } else {
                needsCostReview = true;
            }
        }

        const newBalance = variant.stockQuantity - orig.changeQty;

        const [updatedVariant] = await tx
            .update(productVariants)
            .set({
                stockQuantity: newBalance,
                costPriceKobo: nextCostPriceKobo,
            })
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, variant.id),
                ),
            )
            .returning();

        const [reversalMovement] = await tx
            .insert(inventoryMovements)
            .values({
                vendorId: ctx.vendorId,
                variantId: variant.id,
                ledgerEntryId: reversalLedgerId,
                billId: orig.billId,
                reversedMovementId: orig.id,
                actorUserId: ctx.actorUserId,
                changeQty: -orig.changeQty,
                balanceAfter: newBalance,
                unitCostKobo: orig.unitCostKobo,
                reason: "RESTOCK_REVERSAL",
                note: input.reasonNote,
            })
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "RESTOCK_REVERSED",
            entityType: "VARIANT",
            entityId: variant.id,
            metadata: {
                originalMovementId: orig.id,
                reversalMovementId: reversalMovement!.id,
                reasonNote: input.reasonNote,
                needsCostReview,
            },
        });

        return {
            variant: updatedVariant!,
            reversalMovement: reversalMovement!,
            needsCostReview,
        };
    });
}

/**
 * Audited average-cost override for OWNER / ACCOUNTANT when fixing historical cost errors.
 */
export async function correctAverageCost(
    ctx: ProductActorContext,
    rawInput: CorrectAverageCostInput,
) {
    assertCostPrivilege(ctx.role);

    const parsed = correctAverageCostSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid cost update",
        );
    }

    const input = parsed.data;

    return db.transaction(async (tx) => {
        const [variant] = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, input.variantId),
                ),
            )
            .for("update");

        if (!variant) {
            throw new ProductServiceError("NOT_FOUND", "Variant not found.");
        }

        const [updated] = await tx
            .update(productVariants)
            .set({ costPriceKobo: input.newCostPriceKobo })
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.id, variant.id),
                ),
            )
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "AVERAGE_COST_CORRECTED",
            entityType: "VARIANT",
            entityId: variant.id,
            metadata: {
                previousCostPriceKobo: variant.costPriceKobo,
                newCostPriceKobo: input.newCostPriceKobo,
                reasonNote: input.reasonNote,
            },
        });

        return updated!;
    });
}

/**
 * Market Run / Batch Restock:
 * Records each supplier stop independently while allocating the shared waybill fee
 * across all purchased lines to the exact kobo.
 */
export async function restockBatch(
    ctx: ProductActorContext,
    rawInput: RestockBatchInput,
) {
    assertCostPrivilege(ctx.role);

    const parsed = restockBatchSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid batch restock details",
        );
    }

    return recordRestockMarketRun(ctx, parsed.data);
}

/**
 * Stocktake / Batch Shelf Count:
 * Saves multiple physical count adjustments atomically.
 * Skips rows where actualCount === current stockQuantity to keep stock history clean.
 */
export async function batchAdjustStock(
    ctx: ProductActorContext,
    rawInput: BatchAdjustStockInput,
) {
    const parsed = batchAdjustStockSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid shelf count batch",
        );
    }

    const input = parsed.data;
    const sortedVariantIds = [...input.items.map((i) => i.variantId)].sort();

    return db.transaction(async (tx) => {
        const lockedVariants = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    inArray(productVariants.id, sortedVariantIds),
                ),
            )
            .orderBy(asc(productVariants.id))
            .for("update");

        if (lockedVariants.length !== sortedVariantIds.length) {
            throw new ProductServiceError(
                "NOT_FOUND",
                "One or more product options could not be found.",
            );
        }

        const untracked = lockedVariants.find((v) => !v.trackStock);
        if (untracked) {
            throw new ProductServiceError(
                "INVALID_STATE",
                `Stock tracking is off for "${untracked.label}".`,
            );
        }

        const variantMap = new Map(lockedVariants.map((v) => [v.id, v]));
        const movements = [];
        const warnings: { variantId: string; message: string }[] = [];
        let skippedCount = 0;

        for (const item of input.items) {
            const variant = variantMap.get(item.variantId)!;
            const delta = item.actualCount - variant.stockQuantity;

            if (delta === 0) {
                skippedCount += 1;
                continue;
            }

            if (item.actualCount < variant.reservedQuantity) {
                warnings.push({
                    variantId: variant.id,
                    message:
                        "The new shelf quantity is below the reserved quantity; some existing orders may not be fulfillable.",
                });
            }

            await tx
                .update(productVariants)
                .set({ stockQuantity: item.actualCount })
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.id, variant.id),
                    ),
                );

            const [movement] = await tx
                .insert(inventoryMovements)
                .values({
                    vendorId: ctx.vendorId,
                    variantId: variant.id,
                    actorUserId: ctx.actorUserId,
                    changeQty: delta,
                    balanceAfter: item.actualCount,
                    unitCostKobo: variant.costPriceKobo,
                    reason: item.reason,
                    note: item.note ?? "Shelf count stocktake",
                })
                .returning();

            await tx.insert(auditLogs).values({
                vendorId: ctx.vendorId,
                actorUserId: ctx.actorUserId,
                action: "STOCK_ADJUSTED",
                entityType: "VARIANT",
                entityId: variant.id,
                metadata: {
                    movementId: movement!.id,
                    stocktakeBatch: true,
                    previousStockQuantity: variant.stockQuantity,
                    newStockQuantity: item.actualCount,
                    changeQty: delta,
                    reason: item.reason,
                },
            });

            movements.push(movement!);
        }

        return {
            adjustedCount: movements.length,
            skippedCount,
            movements,
            warnings,
        };
    });
}

/**
 * Bulk Catalog Updates (OWNER / ACCOUNTANT only):
 * Change status, move category, or adjust selling prices (% or fixed ₦) across selected products.
 */
export async function bulkUpdateProducts(
    ctx: ProductActorContext,
    rawInput: BulkUpdateProductsInput,
) {
    assertCostPrivilege(ctx.role);

    const parsed = bulkUpdateProductsSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid bulk update request",
        );
    }

    const input = parsed.data;
    const uniqueProductIds = [...new Set(input.productIds)];

    return db.transaction(async (tx) => {
        const ownedProducts = await tx
            .select({ id: products.id, name: products.name })
            .from(products)
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    inArray(products.id, uniqueProductIds),
                ),
            );

        if (ownedProducts.length !== uniqueProductIds.length) {
            throw new ProductServiceError(
                "NOT_FOUND",
                "One or more selected products could not be found.",
            );
        }

        if (input.operation === "SET_STATUS") {
            await tx
                .update(products)
                .set({ status: input.status })
                .where(
                    and(
                        eq(products.vendorId, ctx.vendorId),
                        inArray(products.id, uniqueProductIds),
                    ),
                );

            await tx.insert(auditLogs).values({
                vendorId: ctx.vendorId,
                actorUserId: ctx.actorUserId,
                action: "PRODUCTS_BULK_STATUS_UPDATED",
                entityType: "PRODUCT",
                entityId: uniqueProductIds[0]!,
                metadata: {
                    productIds: uniqueProductIds,
                    status: input.status,
                    count: uniqueProductIds.length,
                },
            });

            return { updatedCount: uniqueProductIds.length };
        }

        if (input.operation === "SET_CATEGORY") {
            if (input.categoryId !== null) {
                const [cat] = await tx
                    .select({ id: categories.id })
                    .from(categories)
                    .where(
                        and(
                            eq(categories.vendorId, ctx.vendorId),
                            eq(categories.id, input.categoryId),
                        ),
                    )
                    .limit(1);
                if (!cat) {
                    throw new ProductServiceError("NOT_FOUND", "Category not found.");
                }
            }

            await tx
                .update(products)
                .set({ categoryId: input.categoryId })
                .where(
                    and(
                        eq(products.vendorId, ctx.vendorId),
                        inArray(products.id, uniqueProductIds),
                    ),
                );

            await tx.insert(auditLogs).values({
                vendorId: ctx.vendorId,
                actorUserId: ctx.actorUserId,
                action: "PRODUCTS_BULK_CATEGORY_UPDATED",
                entityType: "PRODUCT",
                entityId: uniqueProductIds[0]!,
                metadata: {
                    productIds: uniqueProductIds,
                    categoryId: input.categoryId,
                    count: uniqueProductIds.length,
                },
            });

            return { updatedCount: uniqueProductIds.length };
        }

        // ADJUST_PRICE: lock all variants of the selected products in deterministic order
        const targetVariants = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    inArray(productVariants.productId, uniqueProductIds),
                ),
            )
            .orderBy(asc(productVariants.id))
            .for("update");

        const productNameMap = new Map(ownedProducts.map((p) => [p.id, p.name]));
        const targetVariantIds = targetVariants.map((variant) => variant.id);
        const targetTiers =
            targetVariantIds.length > 0
                ? await tx
                      .select()
                      .from(productPriceTiers)
                      .where(
                          and(
                              eq(productPriceTiers.vendorId, ctx.vendorId),
                              inArray(productPriceTiers.variantId, targetVariantIds),
                          ),
                      )
                      .for("update")
                : [];
        const tierUpdates = adjustPriceTiers(
            targetTiers,
            input.mode,
            input.delta,
        );
        const variantById = new Map(
            targetVariants.map((variant) => [variant.id, variant]),
        );
        const negativeTier = tierUpdates.find(
            (tier) => tier.nextUnitPriceKobo < 0,
        );
        if (negativeTier) {
            const variant = variantById.get(negativeTier.variantId)!;
            const productName = productNameMap.get(variant.productId) ?? "Product";
            const label = variant.isDefault
                ? productName
                : `${productName} (${variant.label})`;
            throw new ProductServiceError(
                "VALIDATION_ERROR",
                `That price drop would make a pack price for "${label}" negative. Adjust the amount or unselect that item.`,
            );
        }

        const updates = targetVariants.map((variant) => {
            const nextPriceKobo = adjustedPriceKobo(
                variant.sellingPriceKobo,
                input.mode,
                input.delta,
            );

            if (nextPriceKobo < 0) {
                const pName = productNameMap.get(variant.productId) ?? "Product";
                const label = variant.isDefault ? pName : `${pName} (${variant.label})`;
                throw new ProductServiceError(
                    "VALIDATION_ERROR",
                    `That price drop would make "${label}" negative. Adjust the amount or unselect that item.`,
                );
            }

            return { variantId: variant.id, nextPriceKobo };
        });

        for (const u of updates) {
            await tx
                .update(productVariants)
                .set({ sellingPriceKobo: u.nextPriceKobo })
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.id, u.variantId),
                    ),
                );
        }

        for (const tier of tierUpdates) {
            await tx
                .update(productPriceTiers)
                .set({ unitPriceKobo: tier.nextUnitPriceKobo })
                .where(
                    and(
                        eq(productPriceTiers.vendorId, ctx.vendorId),
                        eq(productPriceTiers.id, tier.id),
                    ),
                );
        }

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCTS_BULK_PRICE_ADJUSTED",
            entityType: "PRODUCT",
            entityId: uniqueProductIds[0]!,
            metadata: {
                productIds: uniqueProductIds,
                mode: input.mode,
                delta: input.delta,
                variantsUpdated: updates.length,
                priceTiersUpdated: tierUpdates.length,
            },
        });

        return {
            updatedCount: uniqueProductIds.length,
            variantsUpdated: updates.length,
        };
    });
}

/**
 * Clones a product, its variants, and its bulk price tiers into a fresh DRAFT
 * with 0 stock and cleared SKUs so nothing collides or leaks live.
 */
export async function duplicateProduct(
    ctx: ProductActorContext,
    rawInput: DuplicateProductInput,
) {
    const parsed = duplicateProductSchema.safeParse(rawInput);
    if (!parsed.success) {
        throw new ProductServiceError(
            "VALIDATION_ERROR",
            parsed.error.issues[0]?.message ?? "Invalid duplicate request",
        );
    }

    const input = parsed.data;
    const allowCost = canViewCostPrices(ctx.role);

    return db.transaction(async (tx) => {
        const [source] = await tx
            .select()
            .from(products)
            .where(
                and(
                    eq(products.vendorId, ctx.vendorId),
                    eq(products.id, input.productId),
                ),
            )
            .limit(1);

        if (!source) {
            throw new ProductServiceError("NOT_FOUND", "Product not found.");
        }

        const sourceVariants = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    eq(productVariants.productId, source.id),
                ),
            )
            .orderBy(asc(productVariants.createdAt));

        const sourceVariantIds = sourceVariants.map((v) => v.id);
        const sourceTiers =
            sourceVariantIds.length > 0
                ? await tx
                    .select()
                    .from(productPriceTiers)
                    .where(
                        and(
                            eq(productPriceTiers.vendorId, ctx.vendorId),
                            inArray(productPriceTiers.variantId, sourceVariantIds),
                        ),
                    )
                : [];

        const [clonedProduct] = await tx
            .insert(products)
            .values({
                vendorId: ctx.vendorId,
                categoryId: source.categoryId,
                name: input.newName ?? `${source.name} (Copy)`,
                description: source.description,
                type: source.type,
                status: "DRAFT",
                unit: source.unit,
                imageUrl: source.imageUrl,
            })
            .returning();

        const clonedVariants = [];

        for (const sv of sourceVariants) {
            const [cv] = await tx
                .insert(productVariants)
                .values({
                    vendorId: ctx.vendorId,
                    productId: clonedProduct!.id,
                    label: sv.label,
                    sku: null,
                    isDefault: sv.isDefault,
                    sellingPriceKobo: sv.sellingPriceKobo,
                    compareAtPriceKobo: sv.compareAtPriceKobo,
                    costPriceKobo: allowCost ? sv.costPriceKobo : null,
                    trackStock: sv.trackStock,
                    allowBackorder: sv.allowBackorder,
                    stockQuantity: 0,
                    reservedQuantity: 0,
                    lowStockThreshold: sv.lowStockThreshold,
                    isActive: sv.isActive,
                })
                .returning();

            clonedVariants.push(cv!);

            const matchingTiers = sourceTiers.filter((t) => t.variantId === sv.id);
            if (matchingTiers.length > 0) {
                await tx.insert(productPriceTiers).values(
                    matchingTiers.map((t) => ({
                        vendorId: ctx.vendorId,
                        variantId: cv!.id,
                        minQty: t.minQty,
                        unitPriceKobo: t.unitPriceKobo,
                        label: t.label,
                    })),
                );
            }
        }

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.actorUserId,
            action: "PRODUCT_DUPLICATED",
            entityType: "PRODUCT",
            entityId: clonedProduct!.id,
            metadata: {
                sourceProductId: source.id,
                variantsCloned: clonedVariants.length,
            },
        });

        return {
            product: clonedProduct!,
            variants: clonedVariants,
        };
    });
}