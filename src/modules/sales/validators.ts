import { z } from "zod";
import {
    nonNegativeKoboSchema,
    positiveQuantitySchema,
} from "@/shared/lib/numeric-validators";
import {
    CAPTURE_METHODS,
    FULFILLMENT_MODES,
    PAYMENT_METHODS,
} from "./constants";

const positiveKoboSchema = nonNegativeKoboSchema.min(
    1,
    "Amount must be greater than zero.",
);

/**
 * Trims strings and converts empty/whitespace-only values to null
 * so optional DB columns stay clean and never violate non-blank checks.
 */
function optionalNullableText(maxLength: number) {
    return z
        .string()
        .trim()
        .max(maxLength, `Must be ${maxLength} characters or fewer.`)
        .nullish()
        .transform((val) => (val && val.length > 0 ? val : null));
}

export const upsertCustomerSchema = z.object({
    name: z
        .string()
        .trim()
        .min(1, "Customer name is required.")
        .max(120, "Customer name must be 120 characters or fewer."),
    phone: optionalNullableText(30),
    instagramHandle: optionalNullableText(60),
    email: z
        .string()
        .trim()
        .email("Enter a valid email address.")
        .max(160)
        .or(z.literal(""))
        .nullish()
        .transform((val) => (val && val.length > 0 ? val.toLowerCase() : null)),
    defaultAddress: optionalNullableText(300),
    notes: optionalNullableText(1000),
});

export type UpsertCustomerInput = z.infer<typeof upsertCustomerSchema>;

export const orderItemInputSchema = z
    .object({
        variantId: z.string().uuid("Invalid product variant.").nullish(),
        customName: optionalNullableText(160),
        customUnitLabel: optionalNullableText(40),
        quantity: positiveQuantitySchema,
        /**
         * Optional for catalog items (server resolves tiered/base price if omitted).
         * Required for custom one-off items where variantId is null.
         */
        unitPriceKobo: nonNegativeKoboSchema.optional(),
        /**
         * Optional override for custom one-off items.
         * Ignored for catalog items (server snapshots variant.costPriceKobo).
         */
        unitCostKobo: nonNegativeKoboSchema.nullish(),
        discountKobo: nonNegativeKoboSchema.default(0),
    })
    .superRefine((item, ctx) => {
        if (!item.variantId) {
            if (!item.customName) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["customName"],
                    message: "Item name is required for a custom item.",
                });
            }
            if (item.unitPriceKobo === undefined) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["unitPriceKobo"],
                    message: "Unit price is required for a custom item.",
                });
            }
        }

        if (
            item.unitPriceKobo !== undefined &&
            item.discountKobo > item.quantity * item.unitPriceKobo
        ) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["discountKobo"],
                message: "Line discount cannot exceed the line subtotal.",
            });
        }
    });

export type OrderItemInput = z.infer<typeof orderItemInputSchema>;

export const orderPaymentSplitSchema = z.object({
    accountId: z.string().uuid("Select a valid payment account."),
    amountKobo: positiveKoboSchema,
    paymentMethod: z.enum(PAYMENT_METHODS),
    reference: optionalNullableText(120),
    note: optionalNullableText(300),
});

export type OrderPaymentSplitInput = z.infer<typeof orderPaymentSplitSchema>;

export const createOrderSchema = z
    .object({
        customerId: z.string().uuid("Invalid customer.").nullish(),
        customer: upsertCustomerSchema.nullish(),
        salesChannelId: z.string().uuid("Invalid sales channel.").nullish(),
        captureMethod: z.enum(CAPTURE_METHODS).default("MANUAL"),
        fulfillmentMode: z.enum(FULFILLMENT_MODES).default("PAY_RIDER_DIRECTLY"),
        /**
         * New orders start as UNFULFILLED (reserves stock), or can be logged as
         * already DISPATCHED / COMPLETED (deducts stock immediately).
         */
        fulfillmentStatus: z
            .enum(["UNFULFILLED", "DISPATCHED", "COMPLETED"])
            .default("UNFULFILLED"),
        items: z
            .array(orderItemInputSchema)
            .min(1, "Add at least one item to the order.")
            .max(100, "An order cannot have more than 100 line items."),
        discountId: z.string().uuid("Invalid discount.").nullish(),
        discountKobo: nonNegativeKoboSchema.default(0),
        taxKobo: nonNegativeKoboSchema.default(0),
        deliveryFeeKobo: nonNegativeKoboSchema.default(0),
        deliveryZoneName: optionalNullableText(120),
        deliveryAddress: optionalNullableText(300),
        notes: optionalNullableText(1000),
        orderedAt: z.coerce.date().optional(),
        paymentDueDate: z.coerce.date().nullish(),
        payments: z.array(orderPaymentSplitSchema).max(10).default([]),
    })
    .superRefine((data, ctx) => {
        if (!data.customerId && !data.customer) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["customer"],
                message: "Select an existing customer or enter a customer name.",
            });
        }
        if (data.customerId && data.customer) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["customerId"],
                message: "Provide either an existing customer or a new customer, not both.",
            });
        }
    });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const recordOrderPaymentSchema = z.object({
    orderId: z.string().uuid("Invalid order."),
    accountId: z.string().uuid("Select a valid payment account."),
    amountKobo: positiveKoboSchema,
    paymentMethod: z.enum(PAYMENT_METHODS),
    occurredAt: z.coerce.date().optional(),
    reference: optionalNullableText(120),
    note: optionalNullableText(300),
});

export type RecordOrderPaymentInput = z.infer<typeof recordOrderPaymentSchema>;

export const updateFulfillmentStatusSchema = z.object({
    orderId: z.string().uuid("Invalid order."),
    fulfillmentStatus: z.enum(["DISPATCHED", "COMPLETED"]),
    note: optionalNullableText(300),
});

export type UpdateFulfillmentStatusInput = z.infer<
    typeof updateFulfillmentStatusSchema
>;

export const cancelOrderSchema = z.object({
    orderId: z.string().uuid("Invalid order."),
    cancelReason: z
        .string()
        .trim()
        .min(2, "Provide a short reason for cancelling this order.")
        .max(300, "Cancel reason must be 300 characters or fewer."),
    refund: orderPaymentSplitSchema.nullish(),
});

export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

export const refundOrderPaymentSchema = z.object({
    orderId: z.string().uuid("Invalid order."),
    accountId: z.string().uuid("Select a valid refund account."),
    amountKobo: positiveKoboSchema,
    paymentMethod: z.enum(PAYMENT_METHODS),
    occurredAt: z.coerce.date().optional(),
    reference: optionalNullableText(120),
    note: optionalNullableText(300),
});

export type RefundOrderPaymentInput = z.infer<typeof refundOrderPaymentSchema>;

export const editUnfulfilledOrderSchema = z.object({
    orderId: z.string().uuid("Invalid order."),
    items: z
        .array(orderItemInputSchema)
        .min(1, "Order must have at least one item.")
        .max(100, "An order cannot have more than 100 line items.")
        .optional(),
    fulfillmentMode: z.enum(FULFILLMENT_MODES).optional(),
    discountKobo: nonNegativeKoboSchema.optional(),
    taxKobo: nonNegativeKoboSchema.optional(),
    deliveryFeeKobo: nonNegativeKoboSchema.optional(),
    deliveryZoneName: optionalNullableText(120).optional(),
    deliveryAddress: optionalNullableText(300).optional(),
    paymentDueDate: z.coerce.date().nullish().optional(),
    notes: optionalNullableText(1000).optional(),
});

export type EditUnfulfilledOrderInput = z.infer<
    typeof editUnfulfilledOrderSchema
>;

export const assignDispatchAndQuoteSchema = z
    .object({
        orderId: z.string().uuid("Invalid order."),
        riderName: optionalNullableText(120),
        riderPhone: optionalNullableText(30),
        estimatedDeliveryNote: optionalNullableText(160),
        /**
         * - BUYER_PAYS_RIDER: stores riderFeeKobo for customer info only (totalKobo unchanged).
         * - BUYER_PAYS_VENDOR: updates orders.deliveryFeeKobo and recomputes totalKobo.
         * - UNCHANGED: leaves delivery fee as-is (e.g. fixed zone already paid or pickup).
         */
        feeCollection: z
            .enum(["BUYER_PAYS_RIDER", "BUYER_PAYS_VENDOR", "UNCHANGED"])
            .default("UNCHANGED"),
        deliveryFeeKobo: nonNegativeKoboSchema.nullish(),
        markDispatched: z.boolean().default(true),
        /**
         * Optional out-of-pocket rider payout logged directly as a RIDER_PAYOUT expense.
         */
        vendorPaidRider: orderPaymentSplitSchema.nullish(),
        note: optionalNullableText(300),
    })
    .superRefine((data, ctx) => {
        if (
            data.feeCollection === "BUYER_PAYS_VENDOR" &&
            (data.deliveryFeeKobo === null || data.deliveryFeeKobo === undefined)
        ) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["deliveryFeeKobo"],
                message: "Enter the delivery fee to add to the order total.",
            });
        }
    });

export type AssignDispatchAndQuoteInput = z.infer<
    typeof assignDispatchAndQuoteSchema
>;

export const batchUpdateFulfillmentStatusSchema = z.object({
    orderIds: z
        .array(z.string().uuid("Invalid order."))
        .min(1, "Select at least one order.")
        .max(50, "You can update up to 50 orders at once."),
    fulfillmentStatus: z.enum(["DISPATCHED", "COMPLETED"]),
    riderName: optionalNullableText(120),
    riderPhone: optionalNullableText(30),
    estimatedDeliveryNote: optionalNullableText(160),
    note: optionalNullableText(300),
});

export type BatchUpdateFulfillmentStatusInput = z.infer<
    typeof batchUpdateFulfillmentStatusSchema
>;

export const updateCustomerSchema = upsertCustomerSchema.extend({
    customerId: z.string().uuid("Invalid customer."),
});

export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;