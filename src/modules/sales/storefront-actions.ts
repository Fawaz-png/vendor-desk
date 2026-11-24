"use server";

import { revalidatePath } from "next/cache";
import { requireVendorAction } from "@/shared/auth/session";
import { AppError } from "@/shared/lib/errors";
import { SalesServiceError } from "./service";
import type { ActionResult } from "./actions";
import {
    createStorefrontOrderSchema,
    extendReservationSchema,
    lookupPublicOrderSchema,
    submitPaymentProofSchema,
} from "./storefront-validators";
import {
    confirmCustomerDelivery,
    createStorefrontOrder,
    extendOrderReservation,
    submitStorefrontPaymentProof,
} from "./storefront-service";
import { lookupPublicOrderToken } from "./storefront-queries";

function handleStorefrontError(error: unknown): ActionResult<never> {
    if (error instanceof SalesServiceError || error instanceof AppError) {
        return { ok: false, error: error.message };
    }
    console.error("[sales/storefront-actions] Unexpected error:", error);
    return {
        ok: false,
        error: "Something went wrong. Please try again.",
    };
}

export async function createStorefrontOrderAction(
    rawInput: unknown,
): Promise<
    ActionResult<{
        id: string;
        orderCode: string;
        trackingToken: string;
        totalKobo: number;
    }>
> {
    try {
        const parsed = createStorefrontOrderSchema.safeParse(rawInput);
        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please check your order details.",
                fieldErrors: parsed.error.flatten().fieldErrors,
            };
        }

        const order = await createStorefrontOrder(parsed.data);
        revalidatePath(`/${parsed.data.slug}`);
        revalidatePath("/orders");
        revalidatePath("/products");
        revalidatePath("/inventory");

        return {
            ok: true,
            data: {
                id: order.id,
                orderCode: order.orderCode,
                trackingToken: order.trackingToken,
                totalKobo: order.totalKobo,
            },
        };
    } catch (error) {
        return handleStorefrontError(error);
    }
}

export async function submitStorefrontPaymentProofAction(
    rawInput: unknown,
): Promise<ActionResult<{ orderCode: string }>> {
    try {
        const parsed = submitPaymentProofSchema.safeParse(rawInput);
        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Please provide payment proof.",
                fieldErrors: parsed.error.flatten().fieldErrors,
            };
        }

        const res = await submitStorefrontPaymentProof(parsed.data);
        revalidatePath(`/${parsed.data.slug}/track/${parsed.data.trackingToken}`);
        revalidatePath("/orders");

        return { ok: true, data: { orderCode: res.orderCode } };
    } catch (error) {
        return handleStorefrontError(error);
    }
}

export async function confirmCustomerDeliveryAction(
    slug: string,
    trackingToken: string,
): Promise<ActionResult<{ orderCode: string }>> {
    try {
        const res = await confirmCustomerDelivery(slug, trackingToken);
        revalidatePath(`/${slug}/track/${trackingToken}`);
        revalidatePath("/orders");
        return { ok: true, data: { orderCode: res.orderCode } };
    } catch (error) {
        return handleStorefrontError(error);
    }
}

export async function lookupPublicOrderAction(
    rawInput: unknown,
): Promise<ActionResult<{ trackingToken: string }>> {
    try {
        const parsed = lookupPublicOrderSchema.safeParse(rawInput);
        if (!parsed.success) {
            return {
                ok: false,
                error:
                    parsed.error.issues[0]?.message ?? "Enter your order code and phone.",
            };
        }

        const token = await lookupPublicOrderToken(
            parsed.data.slug,
            parsed.data.orderCode,
            parsed.data.phone,
        );

        if (!token) {
            return {
                ok: false,
                error:
                    "No matching order found. Check your order code and phone number.",
            };
        }

        return { ok: true, data: { trackingToken: token } };
    } catch (error) {
        return handleStorefrontError(error);
    }
}

export async function extendOrderReservationAction(
    rawInput: unknown,
): Promise<ActionResult<{ id: string; reservationExpiresAt: string }>> {
    try {
        const { user, vendor } = await requireVendorAction(["OWNER", "STAFF"]);
        const parsed = extendReservationSchema.safeParse(rawInput);
        if (!parsed.success) {
            return {
                ok: false,
                error: parsed.error.issues[0]?.message ?? "Invalid request.",
            };
        }

        const res = await extendOrderReservation(
            { vendorId: vendor.id, userId: user.id },
            parsed.data.orderId,
            parsed.data.extraHours,
        );

        revalidatePath("/orders");
        revalidatePath(`/orders/${res.id}`);

        return {
            ok: true,
            data: {
                id: res.id,
                reservationExpiresAt: res.reservationExpiresAt.toISOString(),
            },
        };
    } catch (error) {
        return handleStorefrontError(error);
    }
}