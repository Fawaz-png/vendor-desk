"use server";

import { revalidatePath } from "next/cache";
import { requireVendorAction } from "@/shared/auth/session";
import {
    handleActionError as handleSharedActionError,
    type ErrorCode,
} from "@/shared/lib/errors";
import {
    cancelOrderSchema,
    createOrderSchema,
    recordOrderPaymentSchema,
    refundOrderPaymentSchema,
    updateFulfillmentStatusSchema,
    assignDispatchAndQuoteSchema,
    batchUpdateFulfillmentStatusSchema,
    editUnfulfilledOrderSchema,
    updateCustomerSchema
} from "./validators";
import {
    cancelOrder,
    createOrder,
    recordOrderPayment,
    refundOrderPayment,
    SalesServiceError,
    updateFulfillmentStatus,
    assignDispatchAndQuote,
    batchUpdateFulfillmentStatus,
    editUnfulfilledOrder,
    updateCustomer
} from "./service";
import { getOrderFormOptions, searchCustomers } from "./queries";
import {
    parseWhatsAppOrder,
    type ParsedWhatsAppOrderDraft,
} from "./ai-parser";

export type ActionResult<T> =
    | { ok: true; data: T }
    | {
        ok: false;
        error: string;
        code?: ErrorCode;
        fieldErrors?: Record<string, string[]>;
        errorId?: string;
    };

function handleActionError(error: unknown, action: string): ActionResult<never> {
    if (error instanceof SalesServiceError) {
        return { ok: false, error: error.message };
    }
    return handleSharedActionError(error, { action });
}

function revalidateSalesPaths(orderId?: string) {
    revalidatePath("/orders");
    if (orderId) {
        revalidatePath(`/orders/${orderId}`);
    }
    revalidatePath("/dashboard");
    revalidatePath("/products");
    revalidatePath("/inventory");
}

export async function createOrderAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; orderCode: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = createOrderSchema.safeParse(rawInput);

        if (!parsed.success) {
            const flattened = parsed.error.flatten();
            const firstError =
                parsed.error.issues[0]?.message ?? "Please check the order details.";
            return {
                ok: false,
                error: firstError,
                fieldErrors: flattened.fieldErrors,
            };
        }

        const order = await createOrder(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(order.id);
        return {
            ok: true,
            data: { id: order.id, orderCode: order.orderCode },
        };
    } catch (error) {
        return handleActionError(error, "createOrderAction");
    }
}

export async function recordOrderPaymentAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; paymentStatus: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = recordOrderPaymentSchema.safeParse(rawInput);

        if (!parsed.success) {
            const flattened = parsed.error.flatten();
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check the payment details.",
                fieldErrors: flattened.fieldErrors,
            };
        }

        const updated = await recordOrderPayment(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(updated.id);
        return {
            ok: true,
            data: { id: updated.id, paymentStatus: updated.paymentStatus },
        };
    } catch (error) {
        return handleActionError(error, "recordOrderPaymentAction");
    }
}

export async function updateFulfillmentStatusAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; fulfillmentStatus: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = updateFulfillmentStatusSchema.safeParse(rawInput);

        if (!parsed.success) {
            const flattened = parsed.error.flatten();
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Invalid fulfillment update.",
                fieldErrors: flattened.fieldErrors,
            };
        }

        const updated = await updateFulfillmentStatus(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(updated.id);
        return {
            ok: true,
            data: { id: updated.id, fulfillmentStatus: updated.fulfillmentStatus },
        };
    } catch (error) {
        return handleActionError(error, "updateFulfillmentStatusAction");
    }
}

export async function cancelOrderAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER"]);
        const parsed = cancelOrderSchema.safeParse(rawInput);

        if (!parsed.success) {
            const flattened = parsed.error.flatten();
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please provide a cancel reason.",
                fieldErrors: flattened.fieldErrors,
            };
        }

        const updated = await cancelOrder(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(updated.id);
        return { ok: true, data: { id: updated.id } };
    } catch (error) {
        return handleActionError(error, "cancelOrderAction");
    }
}

export async function refundOrderPaymentAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; paymentStatus: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER"]);
        const parsed = refundOrderPaymentSchema.safeParse(rawInput);

        if (!parsed.success) {
            const flattened = parsed.error.flatten();
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check the refund details.",
                fieldErrors: flattened.fieldErrors,
            };
        }

        const updated = await refundOrderPayment(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(updated.id);
        return {
            ok: true,
            data: { id: updated.id, paymentStatus: updated.paymentStatus },
        };
    } catch (error) {
        return handleActionError(error, "refundOrderPaymentAction");
    }
}

export async function searchCustomersAction(query: string) {
    try {
        const { vendor } = await requireVendorAction([
            "OWNER",
            "STAFF",
            "ACCOUNTANT",
        ]);
        const results = await searchCustomers(vendor.id, query);
        return { ok: true as const, data: results };
    } catch (error) {
        return handleActionError(error, "searchCustomersAction");
    }
}

export async function editUnfulfilledOrderAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; totalKobo: number }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = editUnfulfilledOrderSchema.safeParse(rawInput);

        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check the order changes.",
                fieldErrors: parsed.error.flatten().fieldErrors,
            };
        }

        const updated = await editUnfulfilledOrder(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(updated.id);
        return {
            ok: true,
            data: { id: updated.id, totalKobo: updated.totalKobo },
        };
    } catch (error) {
        return handleActionError(error, "editUnfulfilledOrderAction");
    }
}

export async function assignDispatchAndQuoteAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; fulfillmentStatus: string; totalKobo: number }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = assignDispatchAndQuoteSchema.safeParse(rawInput);

        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check the dispatch details.",
                fieldErrors: parsed.error.flatten().fieldErrors,
            };
        }

        const updated = await assignDispatchAndQuote(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths(updated.id);
        return {
            ok: true,
            data: {
                id: updated.id,
                fulfillmentStatus: updated.fulfillmentStatus,
                totalKobo: updated.totalKobo,
            },
        };
    } catch (error) {
        return handleActionError(error, "assignDispatchAndQuoteAction");
    }
}

export async function batchUpdateFulfillmentStatusAction(
    rawInput: unknown,
): Promise<ActionResult<{ updatedCount: number; updatedIds: string[] }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = batchUpdateFulfillmentStatusSchema.safeParse(rawInput);

        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check the selected orders.",
                fieldErrors: parsed.error.flatten().fieldErrors,
            };
        }

        const result = await batchUpdateFulfillmentStatus(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidateSalesPaths();
        return { ok: true, data: result };
    } catch (error) {
        return handleActionError(error, "batchUpdateFulfillmentStatusAction");
    }
}

export async function parseWhatsAppOrderAction(
    rawText: string,
): Promise<ActionResult<ParsedWhatsAppOrderDraft>> {
    try {
        const { vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        if (typeof rawText !== "string" || rawText.trim().length < 3) {
            return {
                ok: false,
                error: "Paste a customer message or chat snippet first.",
            };
        }
        if (rawText.length > 6000) {
            return {
                ok: false,
                error: "That chat is too long. Paste just the order part of the conversation.",
            };
        }

        const options = await getOrderFormOptions(vendor.id);
        const draft = await parseWhatsAppOrder({
            rawText,
            catalog: options.variants.map((v) => ({
                variantId: v.variantId,
                productName: v.productName,
                variantLabel: v.variantLabel,
                sellingPriceKobo: v.sellingPriceKobo,
            })),
            deliveryZones: options.deliveryZones.map((z) => ({
                name: z.name,
                feeKobo: z.feeKobo,
            })),
        });

        return { ok: true, data: draft };
    } catch (error) {
        return handleActionError(error, "parseWhatsAppOrderAction");
    }
}

export async function updateCustomerAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = updateCustomerSchema.safeParse(rawInput);

        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check the customer details.",
                fieldErrors: parsed.error.flatten().fieldErrors,
            };
        }

        const updated = await updateCustomer(
            { vendorId: vendor.id, userId: user.id },
            parsed.data,
        );

        revalidatePath("/customers");
        revalidatePath(`/customers/${updated.id}`);
        revalidatePath("/orders");
        return { ok: true, data: { id: updated.id } };
    } catch (error) {
        return handleActionError(error, "updateCustomerAction");
    }
}