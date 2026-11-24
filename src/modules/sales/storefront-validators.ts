import { z } from "zod";
import { positiveQuantitySchema } from "@/shared/lib/numeric-validators";
import { FULFILLMENT_MODES } from "./constants";

function optionalNullableText(maxLength: number) {
    return z
        .string()
        .trim()
        .max(maxLength, `Must be ${maxLength} characters or fewer.`)
        .nullish()
        .transform((val) => (val && val.length > 0 ? val : null));
}

export const createStorefrontOrderSchema = z
    .object({
        slug: z.string().trim().min(1, "Storefront not found."),
        customerName: z
            .string()
            .trim()
            .min(2, "Enter your name.")
            .max(120, "Name is too long."),
        customerPhone: z
            .string()
            .trim()
            .min(7, "Enter a valid WhatsApp / phone number.")
            .max(30, "Phone number is too long."),
        customerEmail: z
            .string()
            .trim()
            .email("Enter a valid email address.")
            .max(160)
            .or(z.literal(""))
            .nullish()
            .transform((val) => (val && val.length > 0 ? val.toLowerCase() : null)),
        fulfillmentMode: z.enum(FULFILLMENT_MODES),
        deliveryZoneId: z.string().uuid("Invalid delivery area.").nullish(),
        deliveryAddress: optionalNullableText(300),
        notes: optionalNullableText(500),
        items: z
            .array(
                z.object({
                    variantId: z.string().uuid("Invalid item."),
                    quantity: positiveQuantitySchema,
                }),
            )
            .min(1, "Add at least one item to your cart.")
            .max(50, "Maximum of 50 items per order."),
    })
    .superRefine((data, ctx) => {
        const needsAddress =
            data.fulfillmentMode === "FIXED_ZONE" ||
            data.fulfillmentMode === "PAY_RIDER_DIRECTLY" ||
            data.fulfillmentMode === "DYNAMIC_QUOTE";

        if (needsAddress && !data.deliveryAddress) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["deliveryAddress"],
                message: "Enter your delivery address.",
            });
        }

        if (data.fulfillmentMode === "FIXED_ZONE" && !data.deliveryZoneId) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["deliveryZoneId"],
                message: "Select your delivery area.",
            });
        }
    });

export type CreateStorefrontOrderInput = z.infer<
    typeof createStorefrontOrderSchema
>;

export const submitPaymentProofSchema = z
    .object({
        slug: z.string().trim().min(1),
        trackingToken: z.string().trim().min(16, "Invalid tracking link."),
        proofMode: z.enum(["RECEIPT_IMAGE", "USSD_OR_THIRD_PARTY"]),
        proofUrl: z
            .string()
            .trim()
            .url("Invalid receipt image URL.")
            .or(z.string().trim().startsWith("/"))
            .nullish()
            .transform((val) => (val && val.length > 0 ? val : null)),
        senderName: optionalNullableText(120),
        senderBank: optionalNullableText(80),
    })
    .superRefine((data, ctx) => {
        if (data.proofMode === "RECEIPT_IMAGE" && !data.proofUrl) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["proofUrl"],
                message: "Upload your transfer receipt screenshot.",
            });
        }
        if (data.proofMode === "USSD_OR_THIRD_PARTY") {
            if (!data.senderName) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["senderName"],
                    message: "Enter the name on the bank account you paid from.",
                });
            }
            if (!data.senderBank) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ["senderBank"],
                    message: "Enter the bank or app used for the transfer.",
                });
            }
        }
    });

export type SubmitPaymentProofInput = z.infer<typeof submitPaymentProofSchema>;

export const lookupPublicOrderSchema = z.object({
    slug: z.string().trim().min(1),
    orderCode: z.string().trim().min(2, "Enter your order code."),
    phone: z.string().trim().min(7, "Enter the phone number used on the order."),
});

export type LookupPublicOrderInput = z.infer<typeof lookupPublicOrderSchema>;

export const extendReservationSchema = z.object({
    orderId: z.string().uuid("Invalid order."),
    extraHours: z.coerce.number().int().min(1).max(72).default(4),
});