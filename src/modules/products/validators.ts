import { z } from "zod";
import {
    inventoryMovementReasonEnum,
    productStatusEnum,
    productTypeEnum,
} from "@/db/schema/enums";
import {
    nonNegativeKoboSchema,
    positiveQuantitySchema,
    quantitySchema,
    safeIntegerSchema,
} from "@/shared/lib/numeric-validators";
import { MOVEMENT_REASON_META } from "./constants";
import { allocateWaybillFee, calculateBatchRestockCost } from "./wac";

const optionalTrimmedString = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .transform((v) => (v.length === 0 ? null : v))
        .nullable()
        .optional();

const productImageUrlSchema = z
    .string()
    .trim()
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional()
    .refine(
        (v) =>
            v === null ||
            v === undefined ||
            /^\/api\/uploads\/product-image\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v) ||
            /^\/uploads\/products\/[a-zA-Z0-9_-]+\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(v) ||
            /^https?:\/\//i.test(v),
        "Image must be an uploaded photo or a valid http(s) link",
    );

export const priceTierInputSchema = z.object({
    minQty: quantitySchema.refine(
        (value) => value >= 2,
        "Pack tier quantity must be at least 2",
    ),
    unitPriceKobo: nonNegativeKoboSchema,
    label: optionalTrimmedString(60),
});

export const variantInputSchema = z.object({
    label: z.string().trim().min(1, "Option name is required").max(100),
    sku: optionalTrimmedString(64),
    sellingPriceKobo: nonNegativeKoboSchema,
    compareAtPriceKobo: nonNegativeKoboSchema.nullable().optional(),
    costPriceKobo: nonNegativeKoboSchema.nullable().optional(),
    trackStock: z.boolean().default(true),
    allowBackorder: z.boolean().default(false),
    openingStockQty: quantitySchema.default(0),
    lowStockThreshold: quantitySchema.nullable().optional(),
    priceTiers: z.array(priceTierInputSchema).max(10).optional(),
});

export const createProductSchema = z
    .object({
        name: z.string().trim().min(1, "Product name is required").max(160),
        description: optionalTrimmedString(2000),
        categoryId: z.uuid().nullable().optional(),
        type: z.enum(productTypeEnum.enumValues).default("PRODUCT"),
        status: z.enum(productStatusEnum.enumValues).default("ACTIVE"),
        unit: optionalTrimmedString(40),
        imageUrl: productImageUrlSchema,
        hasVariants: z.boolean().default(false),
        // Used when hasVariants === false
        defaultVariant: variantInputSchema.omit({ label: true }).optional(),
        // Used when hasVariants === true
        variants: z.array(variantInputSchema).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.hasVariants) {
            if (!data.variants || data.variants.length === 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["variants"],
                    message: "Add at least one option when variants are enabled",
                });
            }
        } else if (!data.defaultVariant) {
            ctx.addIssue({
                code: "custom",
                path: ["defaultVariant"],
                message: "Price details are required",
            });
        }

        const variants = data.hasVariants
            ? data.variants ?? []
            : data.defaultVariant
                ? [data.defaultVariant]
                : [];
        variants.forEach((variant, index) => {
            if (!variant.trackStock) return;
            const prices = [
                variant.sellingPriceKobo,
                variant.costPriceKobo,
            ]            .filter(
                (price): price is number =>
                    price !== null && price !== undefined,
            );
            if (
                prices.some(
                    (price) =>
                        !Number.isSafeInteger(
                            variant.openingStockQty * price,
                        ),
                )
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: data.hasVariants
                        ? ["variants", index, "openingStockQty"]
                        : ["defaultVariant", "openingStockQty"],
                    message: "Shelf value is above the supported range.",
                });
            }
        });
    });

export const updateProductSchema = z.object({
    productId: z.uuid(),
    name: z.string().trim().min(1, "Product name is required").max(160),
    description: optionalTrimmedString(2000),
    categoryId: z.uuid().nullable().optional(),
    type: z.enum(productTypeEnum.enumValues),
    status: z.enum(productStatusEnum.enumValues),
    unit: optionalTrimmedString(40),
    imageUrl: productImageUrlSchema,
});

export const updateVariantSchema = z.object({
    variantId: z.uuid(),
    label: z.string().trim().min(1, "Option name is required").max(100),
    sku: optionalTrimmedString(64),
    sellingPriceKobo: nonNegativeKoboSchema,
    compareAtPriceKobo: nonNegativeKoboSchema.nullable().optional(),
    trackStock: z.boolean(),
    allowBackorder: z.boolean(),
    lowStockThreshold: quantitySchema.nullable().optional(),
    isActive: z.boolean(),
    priceTiers: z.array(priceTierInputSchema).max(10).optional(),
});

export const addVariantSchema = variantInputSchema.extend({
    productId: z.uuid(),
    /** Optional new label to promote an existing single default variant in-place. */
    renameDefaultVariantTo: optionalTrimmedString(100),
}).superRefine((variant, ctx) => {
    const prices = [
        variant.sellingPriceKobo,
        variant.costPriceKobo,
    ].filter((price): price is number => price !== null && price !== undefined);
    if (
        variant.trackStock &&
        prices.some(
            (price) =>
                !Number.isSafeInteger(variant.openingStockQty * price),
        )
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["openingStockQty"],
            message: "Shelf value is above the supported range.",
        });
    }
});

const occurredAtSchema = z.coerce.date().refine(
    (date) => date.getTime() <= Date.now(),
    "Restock date cannot be in the future",
);

const restockLineInputSchema = z.object({
    variantId: z.uuid("Select a valid product option."),
    quantity: positiveQuantitySchema,
    costInputMode: z.enum(["UNIT_COST", "BATCH_TOTAL"]),
    amountKobo: nonNegativeKoboSchema,
});

const restockPaymentInputSchema = z.object({
    accountId: z.uuid(),
    amountKobo: nonNegativeKoboSchema.refine(
        (value) => value > 0,
        "Payment must be greater than zero.",
    ),
});

const restockStopSchema = z.object({
    items: z.array(restockLineInputSchema).min(1).max(50),
    fundingMode: z.enum(["RECORD_PAYMENT", "ALREADY_OWNED"]),
    payments: z.array(restockPaymentInputSchema).max(20).default([]),
    supplierId: z.uuid().nullable().optional(),
    newSupplierName: optionalTrimmedString(120),
    dueDate: z.coerce.date().nullable().optional(),
    note: optionalTrimmedString(500),
});

export const restockMarketRunSchema = z
    .object({
        stops: z.array(restockStopSchema).min(1).max(50),
        waybill: z.object({
            amountKobo: nonNegativeKoboSchema,
            paymentMode: z.enum([
                "PAID_SEPARATELY",
                "INCLUDED_WITH_SUPPLIER",
                "ALREADY_OWNED",
            ]),
            accountId: z.uuid().nullable().optional(),
        }),
        occurredAt: occurredAtSchema.optional(),
    })
    .superRefine((data, ctx) => {
        const allItems = data.stops.flatMap((stop) => stop.items);
        if (allItems.length > 50) {
            ctx.addIssue({
                code: "custom",
                path: ["stops"],
                message: "You can restock up to 50 items per market run.",
            });
        }

        if (
            data.waybill.paymentMode === "INCLUDED_WITH_SUPPLIER" &&
            data.stops.length !== 1
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["waybill", "paymentMode"],
                message:
                    "A waybill can be included with a supplier only when the market run has one stop.",
            });
        }

        if (
            data.waybill.paymentMode === "PAID_SEPARATELY" &&
            data.waybill.amountKobo > 0 &&
            !data.waybill.accountId
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["waybill", "accountId"],
                message: "Select the account used to pay the waybill.",
            });
        }

        const goodsCosts = allItems.map((item) =>
            item.costInputMode === "UNIT_COST"
                ? item.quantity * item.amountKobo
                : item.amountKobo,
        );
        if (
            goodsCosts.some((cost) => !Number.isSafeInteger(cost)) ||
            !Number.isSafeInteger(
                goodsCosts.reduce((sum, cost) => sum + cost, 0) +
                    data.waybill.amountKobo,
            )
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["stops"],
                message: "Restock total is above the supported range.",
            });
            return;
        }

        const lineWaybills = allocateWaybillFee(
            allItems.map((item, index) => ({
                goodsCostKobo: goodsCosts[index]!,
                quantity: item.quantity,
            })),
            data.waybill.amountKobo,
        );
        let lineIndex = 0;

        data.stops.forEach((stop, stopIndex) => {
            const stopVariantIds = stop.items.map((item) => item.variantId);
            if (new Set(stopVariantIds).size !== stopVariantIds.length) {
                ctx.addIssue({
                    code: "custom",
                    path: ["stops", stopIndex, "items"],
                    message: "Each product option can only appear once per stop.",
                });
            }

            const waybillForStop = lineWaybills
                .slice(lineIndex, lineIndex + stop.items.length)
                .reduce((sum, fee) => sum + fee, 0);
            const goodsForStop = stop.items.reduce(
                (sum, item) =>
                    sum +
                    (item.costInputMode === "UNIT_COST"
                        ? item.quantity * item.amountKobo
                        : item.amountKobo),
                0,
            );
            lineIndex += stop.items.length;

            if (stop.fundingMode === "ALREADY_OWNED" && stop.payments.length > 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["stops", stopIndex, "payments"],
                    message: "Already-owned stock cannot have recorded payments.",
                });
            }

            if (stop.fundingMode === "RECORD_PAYMENT") {
                const payable =
                    goodsForStop +
                    (data.waybill.paymentMode === "INCLUDED_WITH_SUPPLIER"
                        ? waybillForStop
                        : 0);
                const paid = stop.payments.reduce(
                    (sum, payment) => sum + payment.amountKobo,
                    0,
                );

                if (!Number.isSafeInteger(paid)) {
                    ctx.addIssue({
                        code: "custom",
                        path: ["stops", stopIndex, "payments"],
                        message: "Payment total is above the supported range.",
                    });
                    return;
                }

                if (paid > payable) {
                    ctx.addIssue({
                        code: "custom",
                        path: ["stops", stopIndex, "payments"],
                        message: "Payments cannot exceed this stop's payable amount.",
                    });
                }

                if (
                    paid < payable &&
                    !stop.supplierId &&
                    !stop.newSupplierName
                ) {
                    ctx.addIssue({
                        code: "custom",
                        path: ["stops", stopIndex, "supplierId"],
                        message:
                            "Select or enter a supplier name for the unpaid balance.",
                    });
                }
            }
        });

    });

const legacyRestockVariantSchema = z
    .object({
        variantId: z.uuid(),
        quantity: positiveQuantitySchema,
        costInputMode: z.enum(["UNIT_COST", "BATCH_TOTAL"]),
        amountKobo: nonNegativeKoboSchema,
        waybillFeeKobo: nonNegativeKoboSchema.default(0),
        fundingMode: z.enum(["ALREADY_OWNED", "RECORD_PAYMENT"]),
        /** Required when fundingMode === RECORD_PAYMENT. Can be 0 (full credit), partial, or full total. */
        amountPaidNowKobo: nonNegativeKoboSchema.optional(),
        accountId: z.uuid().nullable().optional(),
        supplierId: z.uuid().nullable().optional(),
        newSupplierName: optionalTrimmedString(120),
        dueDate: z.coerce.date().nullable().optional(),
        note: optionalTrimmedString(500),
        occurredAt: occurredAtSchema.optional(),
    })
    .superRefine((data, ctx) => {
        const goodsCostKobo =
            data.costInputMode === "UNIT_COST"
                ? data.quantity * data.amountKobo
                : data.amountKobo;
        if (
            !Number.isSafeInteger(goodsCostKobo) ||
            !Number.isSafeInteger(goodsCostKobo + data.waybillFeeKobo)
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["amountKobo"],
                message: "Restock total is above the supported range.",
            });
            return;
        }
        if (data.fundingMode !== "RECORD_PAYMENT") return;

        const { totalLandedCostKobo } = calculateBatchRestockCost({
            quantity: data.quantity,
            costInputMode: data.costInputMode,
            amountKobo: data.amountKobo,
            waybillFeeKobo: data.waybillFeeKobo,
        });

        const paidNow = data.amountPaidNowKobo ?? totalLandedCostKobo;

        if (paidNow > totalLandedCostKobo) {
            ctx.addIssue({
                code: "custom",
                path: ["amountPaidNowKobo"],
                message: "Amount paid now cannot exceed total restock cost",
            });
        }

        if (paidNow > 0 && !data.accountId) {
            ctx.addIssue({
                code: "custom",
                path: ["accountId"],
                message: "Select the account used for this payment",
            });
        }

        const unpaidBalance = totalLandedCostKobo - paidNow;
        if (unpaidBalance > 0 && !data.supplierId && !data.newSupplierName) {
            ctx.addIssue({
                code: "custom",
                path: ["supplierId"],
                message: "Select or enter a supplier name for the unpaid balance",
            });
        }
    });

export const restockVariantSchema = z.union([
    legacyRestockVariantSchema,
    restockMarketRunSchema,
]);

export type RestockMarketRunInput = z.infer<typeof restockMarketRunSchema>;

const adjustmentReasons = inventoryMovementReasonEnum.enumValues.filter(
    (r) => MOVEMENT_REASON_META[r].userSelectableInAdjustment,
) as [
        (typeof inventoryMovementReasonEnum.enumValues)[number],
        ...(typeof inventoryMovementReasonEnum.enumValues)[number][],
    ];

export const adjustStockSchema = z
    .object({
        variantId: z.uuid(),
        mode: z.enum(["DELTA", "SET_COUNT"]),
        /** For DELTA: signed non-zero integer. For SET_COUNT: target actual count on shelf. */
        quantity: safeIntegerSchema
            .min(-2_147_483_647)
            .max(2_147_483_647),
        reason: z.enum(adjustmentReasons),
        note: optionalTrimmedString(500),
    })
    .superRefine((data, ctx) => {
        const meta = MOVEMENT_REASON_META[data.reason];

        if (data.mode === "DELTA") {
            if (data.quantity === 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["quantity"],
                    message: "Quantity change cannot be zero",
                });
            }
            if (meta.direction === "IN" && data.quantity < 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["quantity"],
                    message: `${meta.label} must add stock`,
                });
            }
            if (meta.direction === "OUT" && data.quantity > 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["quantity"],
                    message: `${meta.label} must remove stock`,
                });
            }
        }
    });

export const reverseRestockSchema = z.object({
    movementId: z.uuid(),
    reasonNote: z
        .string()
        .trim()
        .min(3, "Briefly explain why you are reversing this restock")
        .max(500),
});

export const correctAverageCostSchema = z.object({
    variantId: z.uuid(),
    newCostPriceKobo: nonNegativeKoboSchema.nullable(),
    reasonNote: z
        .string()
        .trim()
        .min(3, "Briefly explain why you are updating the average cost")
        .max(500),
});

export const createCategorySchema = z.object({
    name: z.string().trim().min(1, "Category name is required").max(80),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>;
export type AddVariantInput = z.infer<typeof addVariantSchema>;
export type RestockVariantInput = z.infer<typeof restockVariantSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
export type ReverseRestockInput = z.infer<typeof reverseRestockSchema>;
export type CorrectAverageCostInput = z.infer<typeof correctAverageCostSchema>;

// --- Phase 2.4 Power Operations ---

export const restockBatchSchema = restockMarketRunSchema;

export type RestockBatchInput = RestockMarketRunInput;

export const batchAdjustStockItemSchema = z.object({
    variantId: z.uuid("Select a valid product option."),
    actualCount: quantitySchema,
    reason: z.enum([
        "MANUAL_ADJUSTMENT",
        "DAMAGE",
        "PROMO_GIFT",
        "THEFT_LOSS",
        "RETURN",
    ]),
    note: z.string().trim().max(300).nullable().optional(),
});

export const batchAdjustStockSchema = z
    .object({
        items: z
            .array(batchAdjustStockItemSchema)
            .min(1, "No shelf count changes to save.")
            .max(100, "Save up to 100 shelf counts at once."),
    })
    .refine(
        (data) => {
            const ids = data.items.map((i) => i.variantId);
            return new Set(ids).size === ids.length;
        },
        {
            message: "Duplicate product option in stocktake batch.",
            path: ["items"],
        },
    );

export type BatchAdjustStockInput = z.infer<typeof batchAdjustStockSchema>;

export const bulkUpdateProductsSchema = z.discriminatedUnion("operation", [
    z.object({
        operation: z.literal("SET_STATUS"),
        productIds: z.array(z.uuid()).min(1).max(100),
        status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]),
    }),
    z.object({
        operation: z.literal("SET_CATEGORY"),
        productIds: z.array(z.uuid()).min(1).max(100),
        categoryId: z.uuid().nullable(),
    }),
    z.object({
        operation: z.literal("ADJUST_PRICE"),
        productIds: z.array(z.uuid()).min(1).max(100),
        mode: z.enum(["PERCENT", "FIXED_KOBO"]),
        delta: z
            .number()
            .max(Number.MAX_SAFE_INTEGER)
            .min(Number.MIN_SAFE_INTEGER)
            .refine((v) => v !== 0, "Price adjustment cannot be zero."),
    }),
]).superRefine((data, ctx) => {
    if (data.operation !== "ADJUST_PRICE") return;
    if (
        data.mode === "PERCENT" &&
        (data.delta <= -100 || Math.abs(data.delta) > 10_000)
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["delta"],
            message: "Percentage adjustment must be above -100% and no more than 10,000%.",
        });
    } else if (
        data.mode === "FIXED_KOBO" &&
        !Number.isSafeInteger(data.delta)
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["delta"],
            message: "Price adjustment is outside the supported range.",
        });
    }
});

export type BulkUpdateProductsInput = z.infer<typeof bulkUpdateProductsSchema>;

export const duplicateProductSchema = z.object({
    productId: z.uuid("Invalid product."),
    newName: z.string().trim().min(1).max(160).optional(),
});

export type DuplicateProductInput = z.infer<typeof duplicateProductSchema>;