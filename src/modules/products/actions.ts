"use server";

import { revalidatePath } from "next/cache";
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
    duplicateProduct,
    restockBatch,
    restockVariant,
    reverseRestock,
    updateProduct,
    updateVariant,
    type ProductActorContext,
} from "./service";
import { listInventoryMovements } from "./queries";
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

        const authCtx = await requireVendorAction();
        userId = authCtx.user.id;
        vendorId = authCtx.vendor.id;
        const data = await listInventoryMovements(
            { vendorId, role: authCtx.role },
            { limit: 100, offset: input.offset },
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