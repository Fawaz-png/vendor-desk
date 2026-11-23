"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { del } from "@vercel/blob";
import { requireVendorAction, type VendorRole } from "@/shared/auth/session";
import {
    AppError,
    handleActionError,
    type ActionResult,
} from "@/shared/lib/errors";
import { COST_PRIVILEGED_ROLES } from "./constants";
import {
    addVariant,
    adjustStock,
    batchAdjustStock,
    bulkUpdateProducts,
    correctAverageCost,
    createCategory,
    createProduct,
    deleteProduct,
    duplicateProduct,
    archiveProduct,
    restockBatch,
    restockVariant,
    restoreProduct,
    reverseRestock,
    updateProduct,
    updateVariant,
    type ProductActorContext,
} from "./service";
import {
    listInventoryMovements,
    listProducts,
    type ListProductsFilters,
} from "./queries";
import type { ProductSortOption } from "./queries";
import type {
    AddVariantInput,
    AdjustStockInput,
    BatchAdjustStockInput,
    BulkUpdateProductsInput,
    CorrectAverageCostInput,
    CreateProductInput,
    DuplicateProductInput,
    RestockBatchInput,
    RestockVariantInput,
    ReverseRestockInput,
    UpdateProductInput,
    UpdateVariantInput,
} from "./validators";

const COST_ROLES: VendorRole[] = Array.from(COST_PRIVILEGED_ROLES);
const CATALOG_PATHS = ["/products", "/inventory", "/dashboard"];
const productExportFiltersSchema = z.object({
    q: z.string().trim().max(200).default(""),
    category: z.union([z.literal(""), z.uuid()]).default(""),
    status: z
        .enum(["ALL_ACTIVE_AND_DRAFT", "ACTIVE", "DRAFT", "ARCHIVED", "ALL"])
        .default("ALL_ACTIVE_AND_DRAFT"),
    type: z.enum(["ALL", "PRODUCT", "SERVICE", "DIGITAL"]).default("ALL"),
    stock: z
        .enum([
            "ALL",
            "IN_STOCK",
            "LOW_STOCK",
            "OUT_OF_STOCK",
            "LOW_OR_OUT",
            "UNTRACKED",
        ])
        .default("ALL"),
    margin: z
        .enum(["ALL", "MISSING_COST", "NEGATIVE", "UNDER_20"])
        .default("ALL"),
    sort: z
        .enum([
            "updated_desc",
            "newest",
            "name_asc",
            "price_asc",
            "price_desc",
            "stock_asc",
            "margin_asc",
            "value_desc",
        ])
        .default("updated_desc"),
});

export async function listProductsForExportAction(input: unknown) {
    let userId: string | undefined;
    let vendorId: string | undefined;
    try {
        const ctx = await requireVendorAction();
        userId = ctx.user.id;
        vendorId = ctx.vendor.id;
        const filters = productExportFiltersSchema.parse(input);
        const listFilters: ListProductsFilters = {
            search: filters.q || undefined,
            categoryId: filters.category || undefined,
            status: filters.status,
            type: filters.type,
            stockFilter: filters.stock,
            marginFilter: filters.margin,
            sortBy: filters.sort as ProductSortOption,
        };
        return {
            ok: true as const,
            data: await listProducts(
                { vendorId: ctx.vendor.id, role: ctx.role },
                listFilters,
            ),
        };
    } catch (error) {
        return handleActionError(error, {
            action: "listProductsForExportAction",
            userId,
            vendorId,
        });
    }
}

async function runProductAction<T>(
    actionName: string,
    allowedRoles: VendorRole[] | undefined,
    fn: (ctx: ProductActorContext) => Promise<T>,
    pathsToRevalidate: string[] = CATALOG_PATHS,
    revalidateDetailPages = true,
): Promise<ActionResult<T>> {
    let userId: string | undefined;
    let vendorId: string | undefined;

    try {
        const authCtx = await requireVendorAction(allowedRoles);
        userId = authCtx.user.id;
        vendorId = authCtx.vendor.id;

        const data = await fn({
            vendorId: authCtx.vendor.id,
            actorUserId: authCtx.user.id,
            role: authCtx.role,
        });

        for (const path of pathsToRevalidate) {
            revalidatePath(path);
        }
        if (revalidateDetailPages) {
            revalidatePath("/products/[id]", "page");
        }

        return { ok: true, data };
    } catch (err) {
        return handleActionError(err, {
            action: actionName,
            userId,
            vendorId,
        });
    }
}

export async function createCategoryAction(input: { name: string }) {
    return runProductAction(
        "createCategoryAction",
        undefined,
        (ctx) => createCategory(ctx, input),
        ["/products", "/inventory"],
        false,
    );
}

export async function createProductAction(input: CreateProductInput) {
    return runProductAction("createProductAction", undefined, (ctx) =>
        createProduct(ctx, input),
    );
}

export async function updateProductAction(input: UpdateProductInput) {
    return runProductAction("updateProductAction", undefined, (ctx) =>
        updateProduct(ctx, input),
    );
}

export async function archiveProductAction(input: unknown) {
    return runProductAction("archiveProductAction", undefined, (ctx) => {
        const parsed = z.object({ productId: z.uuid() }).safeParse(input);
        if (!parsed.success) {
            throw new AppError("VALIDATION_ERROR", "Invalid item.");
        }
        return archiveProduct(ctx, parsed.data.productId);
    });
}

export async function restoreProductAction(input: unknown) {
    return runProductAction("restoreProductAction", undefined, (ctx) => {
        const parsed = z.object({ productId: z.uuid() }).safeParse(input);
        if (!parsed.success) {
            throw new AppError("VALIDATION_ERROR", "Invalid item.");
        }
        return restoreProduct(ctx, parsed.data.productId);
    });
}

export async function deleteProductAction(input: unknown) {
    const result = await runProductAction(
        "deleteProductAction",
        ["OWNER"],
        (ctx) => {
            const parsed = z.object({ productId: z.uuid() }).safeParse(input);
            if (!parsed.success) {
                throw new AppError("VALIDATION_ERROR", "Invalid item.");
            }
            return deleteProduct(
                ctx,
                parsed.data.productId,
                Boolean(process.env.BLOB_READ_WRITE_TOKEN),
            );
        },
    );
    if (!result.ok || !result.data.blobUrl) {
        return result.ok
            ? {
                  ok: true as const,
                  data: { productName: result.data.productName, photoCleanupFailed: false },
              }
            : result;
    }

    const token = process.env.BLOB_READ_WRITE_TOKEN;
    if (!token) {
        console.error("Could not remove a product photo because Blob storage is not configured.", {
            action: "deleteProductAction",
        });
        return {
            ok: true as const,
            data: { productName: result.data.productName, photoCleanupFailed: true },
        };
    }
    try {
        await del(result.data.blobUrl, { token });
        return {
            ok: true as const,
            data: { productName: result.data.productName, photoCleanupFailed: false },
        };
    } catch (error) {
        console.error("Could not remove a deleted product's photo from Blob storage.", {
            action: "deleteProductAction",
            error,
        });
        return {
            ok: true as const,
            data: { productName: result.data.productName, photoCleanupFailed: true },
        };
    }
}

export async function duplicateProductAction(input: DuplicateProductInput) {
    return runProductAction("duplicateProductAction", undefined, (ctx) =>
        duplicateProduct(ctx, input),
    );
}

export async function bulkUpdateProductsAction(input: BulkUpdateProductsInput) {
    return runProductAction("bulkUpdateProductsAction", COST_ROLES, (ctx) =>
        bulkUpdateProducts(ctx, input),
    );
}

export async function addVariantAction(input: AddVariantInput) {
    return runProductAction("addVariantAction", undefined, (ctx) =>
        addVariant(ctx, input),
    );
}

export async function updateVariantAction(input: UpdateVariantInput) {
    return runProductAction("updateVariantAction", undefined, (ctx) =>
        updateVariant(ctx, input),
    );
}

export async function restockVariantAction(input: RestockVariantInput) {
    return runProductAction("restockVariantAction", COST_ROLES, (ctx) =>
        restockVariant(ctx, input),
    );
}

export async function restockBatchAction(input: RestockBatchInput) {
    return runProductAction("restockBatchAction", COST_ROLES, (ctx) =>
        restockBatch(ctx, input),
    );
}

export async function adjustStockAction(input: AdjustStockInput) {
    return runProductAction("adjustStockAction", undefined, (ctx) =>
        adjustStock(ctx, input),
    );
}

export async function batchAdjustStockAction(input: BatchAdjustStockInput) {
    return runProductAction("batchAdjustStockAction", undefined, (ctx) =>
        batchAdjustStock(ctx, input),
    );
}

export async function reverseRestockAction(input: ReverseRestockInput) {
    return runProductAction("reverseRestockAction", COST_ROLES, (ctx) =>
        reverseRestock(ctx, input),
    );
}

export async function listInventoryMovementsPageAction(input: {
    offset: number;
    period: "ALL" | "7D" | "30D" | "90D";
}) {
    let userId: string | undefined;
    let vendorId: string | undefined;

    try {
        if (
            !Number.isSafeInteger(input.offset) ||
            input.offset < 0 ||
            input.offset > 10_000_000
        ) {
            throw new AppError("VALIDATION_ERROR", "Invalid movement page.");
        }
        if (!["ALL", "7D", "30D", "90D"].includes(input.period)) {
            throw new AppError("VALIDATION_ERROR", "Invalid history date range.");
        }

        const authCtx = await requireVendorAction();
        userId = authCtx.user.id;
        vendorId = authCtx.vendor.id;
        const days =
            input.period === "7D"
                ? 7
                : input.period === "30D"
                    ? 30
                    : input.period === "90D"
                        ? 90
                        : null;
        const dateFrom = days
            ? new Date(Date.now() - days * 24 * 60 * 60 * 1000)
            : undefined;
        const data = await listInventoryMovements(
            { vendorId, role: authCtx.role },
            { limit: 100, offset: input.offset, dateFrom },
        );
        return { ok: true, data };
    } catch (err) {
        return handleActionError(err, {
            action: "listInventoryMovementsPageAction",
            userId,
            vendorId,
        });
    }
}

export async function correctAverageCostAction(input: CorrectAverageCostInput) {
    return runProductAction("correctAverageCostAction", COST_ROLES, (ctx) =>
        correctAverageCost(ctx, input),
    );
}