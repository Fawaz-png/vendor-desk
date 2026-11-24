import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { deliveryZones, salesChannels, vendors } from "@/db/schema/identity";
import { productVariants } from "@/db/schema/catalog";
import { orderItems, orders } from "@/db/schema/sales";
import { auditLogs } from "@/db/schema/finance";
import { createOrder, SalesServiceError, type SalesServiceContext } from "./service";
import { createOrderSchema } from "./validators";
import type {
    CreateStorefrontOrderInput,
    SubmitPaymentProofInput,
} from "./storefront-validators";

const DEFAULT_RESERVATION_HOLD_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Lazily releases expired, unpaid storefront reservations for a vendor.
 * Safe to call before storefront catalog reads, checkout, or /orders loads.
 * Skips any order where the buyer has already submitted a payment proof claim.
 */
export async function releaseExpiredReservations(vendorId: string): Promise<number> {
    const now = new Date();

    const candidateIds = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
            and(
                eq(orders.vendorId, vendorId),
                eq(orders.stockState, "RESERVED"),
                eq(orders.fulfillmentStatus, "UNFULFILLED"),
                eq(orders.paymentStatus, "UNPAID"),
                isNull(orders.paymentClaimedAt),
                lte(orders.reservationExpiresAt, now),
            ),
        )
        .limit(50);

    if (candidateIds.length === 0) return 0;

    return db.transaction(async (tx) => {
        const lockedOrders = await tx
            .select({
                id: orders.id,
                orderCode: orders.orderCode,
            })
            .from(orders)
            .where(
                and(
                    eq(orders.vendorId, vendorId),
                    inArray(
                        orders.id,
                        candidateIds.map((c) => c.id),
                    ),
                    eq(orders.stockState, "RESERVED"),
                    eq(orders.fulfillmentStatus, "UNFULFILLED"),
                    eq(orders.paymentStatus, "UNPAID"),
                    isNull(orders.paymentClaimedAt),
                    lte(orders.reservationExpiresAt, now),
                ),
            )
            .orderBy(orders.id)
            .for("update");

        if (lockedOrders.length === 0) return 0;

        const expiredOrderIds = lockedOrders.map((o) => o.id);
        const items = await tx
            .select({
                variantId: orderItems.variantId,
                quantity: orderItems.quantity,
            })
            .from(orderItems)
            .where(
                and(
                    eq(orderItems.vendorId, vendorId),
                    inArray(orderItems.orderId, expiredOrderIds),
                ),
            );

        const releaseQtyByVariant = new Map<string, number>();
        for (const item of items) {
            if (!item.variantId) continue;
            releaseQtyByVariant.set(
                item.variantId,
                (releaseQtyByVariant.get(item.variantId) ?? 0) + item.quantity,
            );
        }

        const sortedVariantIds = [...releaseQtyByVariant.keys()].sort();
        if (sortedVariantIds.length > 0) {
            const lockedVariants = await tx
                .select({
                    id: productVariants.id,
                    trackStock: productVariants.trackStock,
                    reservedQuantity: productVariants.reservedQuantity,
                })
                .from(productVariants)
                .where(
                    and(
                        eq(productVariants.vendorId, vendorId),
                        inArray(productVariants.id, sortedVariantIds),
                    ),
                )
                .orderBy(productVariants.id)
                .for("update");

            for (const variant of lockedVariants) {
                if (!variant.trackStock) continue;
                const qtyToRelease = releaseQtyByVariant.get(variant.id) ?? 0;
                if (qtyToRelease <= 0) continue;

                await tx
                    .update(productVariants)
                    .set({
                        reservedQuantity: Math.max(0, variant.reservedQuantity - qtyToRelease),
                    })
                    .where(
                        and(
                            eq(productVariants.vendorId, vendorId),
                            eq(productVariants.id, variant.id),
                        ),
                    );
            }
        }

        await tx
            .update(orders)
            .set({
                fulfillmentStatus: "CANCELLED",
                stockState: "NONE",
                cancelReason: "Reservation expired (no payment received within hold window)",
            })
            .where(
                and(
                    eq(orders.vendorId, vendorId),
                    inArray(orders.id, expiredOrderIds),
                ),
            );

        return lockedOrders.length;
    });
}

/**
 * Public zero-login checkout from /{slug}.
 * Resolves all prices and fixed-zone delivery fees server-side and holds stock for 2 hours.
 */
export async function createStorefrontOrder(input: CreateStorefrontOrderInput) {
    const [vendor] = await db
        .select({
            id: vendors.id,
            slug: vendors.slug,
            businessName: vendors.businessName,
            createdByUserId: vendors.createdByUserId,
            fulfillmentModes: vendors.fulfillmentModes,
        })
        .from(vendors)
        .where(eq(vendors.slug, input.slug.toLowerCase()));

    if (!vendor) {
        throw new SalesServiceError("NOT_FOUND", "Storefront was not found.");
    }

    // Release any expired holds first so legitimate buyers see true availability
    await releaseExpiredReservations(vendor.id);

    // Resolve delivery zone fee server-side when FIXED_ZONE is chosen
    let deliveryFeeKobo = 0;
    let deliveryZoneName: string | null = null;

    if (input.fulfillmentMode === "FIXED_ZONE" && input.deliveryZoneId) {
        const [zone] = await db
            .select({
                id: deliveryZones.id,
                name: deliveryZones.name,
                feeKobo: deliveryZones.feeKobo,
            })
            .from(deliveryZones)
            .where(
                and(
                    eq(deliveryZones.vendorId, vendor.id),
                    eq(deliveryZones.id, input.deliveryZoneId),
                    eq(deliveryZones.isActive, true),
                ),
            );

        if (!zone) {
            throw new SalesServiceError(
                "VALIDATION",
                "Selected delivery area is no longer available.",
            );
        }

        deliveryZoneName = zone.name;
        deliveryFeeKobo = zone.feeKobo ?? 0;
    }

    // Attach "Storefront" sales channel automatically if the vendor has one
    const [storefrontChannel] = await db
        .select({ id: salesChannels.id })
        .from(salesChannels)
        .where(
            and(
                eq(salesChannels.vendorId, vendor.id),
                eq(salesChannels.isActive, true),
                sql`lower(${salesChannels.slug}) IN ('storefront', 'website', 'web')`,
            ),
        )
        .limit(1);

    const parsedOrderInput = createOrderSchema.parse({
        customer: {
            name: input.customerName,
            phone: input.customerPhone,
            email: input.customerEmail ?? null,
            defaultAddress: input.deliveryAddress ?? null,
        },
        salesChannelId: storefrontChannel?.id ?? null,
        captureMethod: "STOREFRONT",
        fulfillmentMode: input.fulfillmentMode,
        fulfillmentStatus: "UNFULFILLED",
        items: input.items.map((item) => ({
            variantId: item.variantId,
            quantity: item.quantity,
            discountKobo: 0,
        })),
        deliveryFeeKobo,
        deliveryZoneName,
        deliveryAddress: input.deliveryAddress ?? null,
        notes: input.notes ?? null,
        payments: [],
    });

    const order = await createOrder(
        { vendorId: vendor.id, userId: vendor.createdByUserId },
        parsedOrderInput,
    );

    // Set 2-hour hold expiry if stock was reserved
    const reservationExpiresAt =
        order.stockState === "RESERVED"
            ? new Date(Date.now() + DEFAULT_RESERVATION_HOLD_MS)
            : null;

    if (reservationExpiresAt) {
        await db
            .update(orders)
            .set({ reservationExpiresAt })
            .where(and(eq(orders.vendorId, vendor.id), eq(orders.id, order.id)));
    }

    return {
        id: order.id,
        orderCode: order.orderCode,
        trackingToken: order.trackingToken,
        totalKobo: order.totalKobo,
        reservationExpiresAt,
    };
}

/**
 * Records a buyer's mandatory payment proof claim without altering the vendor's ledger.
 * Pauses auto-expiry once proof is submitted so the vendor has time to verify the bank alert.
 */
export async function submitStorefrontPaymentProof(
    input: SubmitPaymentProofInput,
) {
    const [vendor] = await db
        .select({ id: vendors.id })
        .from(vendors)
        .where(eq(vendors.slug, input.slug.toLowerCase()));

    if (!vendor) {
        throw new SalesServiceError("NOT_FOUND", "Storefront was not found.");
    }

    const [order] = await db
        .select({
            id: orders.id,
            orderCode: orders.orderCode,
            fulfillmentStatus: orders.fulfillmentStatus,
            paymentStatus: orders.paymentStatus,
        })
        .from(orders)
        .where(
            and(
                eq(orders.vendorId, vendor.id),
                eq(orders.trackingToken, input.trackingToken),
            ),
        );

    if (!order) {
        throw new SalesServiceError("NOT_FOUND", "Order was not found.");
    }
    if (order.fulfillmentStatus === "CANCELLED") {
        throw new SalesServiceError(
            "INVALID_STATE",
            "This order has expired or been cancelled. Please place a new order.",
        );
    }
    if (order.paymentStatus === "PAID") {
        throw new SalesServiceError(
            "INVALID_STATE",
            "Payment for this order is already confirmed.",
        );
    }

    const claimedAt = new Date();
    await db
        .update(orders)
        .set({
            paymentClaimedAt: claimedAt,
            paymentClaimedSenderName: input.senderName ?? null,
            paymentClaimedBank: input.senderBank ?? null,
            paymentProofUrl: input.proofUrl ?? null,
            // Clear expiry so stock stays held while vendor verifies the transfer
            reservationExpiresAt: null,
        })
        .where(and(eq(orders.vendorId, vendor.id), eq(orders.id, order.id)));

    return {
        orderCode: order.orderCode,
        paymentClaimedAt: claimedAt,
    };
}

/**
 * Allows the buyer on /{slug}/track/{token} to confirm they received a DISPATCHED package,
 * automatically moving the order to COMPLETED so the vendor doesn't have to close it manually.
 */
export async function confirmCustomerDelivery(
    slug: string,
    trackingToken: string,
) {
    const [vendor] = await db
        .select({ id: vendors.id })
        .from(vendors)
        .where(eq(vendors.slug, slug.toLowerCase()));

    if (!vendor) {
        throw new SalesServiceError("NOT_FOUND", "Storefront was not found.");
    }

    const [order] = await db
        .select({
            id: orders.id,
            orderCode: orders.orderCode,
            fulfillmentStatus: orders.fulfillmentStatus,
        })
        .from(orders)
        .where(
            and(
                eq(orders.vendorId, vendor.id),
                eq(orders.trackingToken, trackingToken),
            ),
        );

    if (!order) {
        throw new SalesServiceError("NOT_FOUND", "Order was not found.");
    }
    if (order.fulfillmentStatus === "COMPLETED") {
        return { orderCode: order.orderCode, alreadyCompleted: true };
    }
    if (order.fulfillmentStatus !== "DISPATCHED") {
        throw new SalesServiceError(
            "INVALID_STATE",
            "This order can only be confirmed as received once it has been sent out.",
        );
    }

    await db
        .update(orders)
        .set({
            fulfillmentStatus: "COMPLETED",
            customerConfirmedDeliveryAt: new Date(),
        })
        .where(and(eq(orders.vendorId, vendor.id), eq(orders.id, order.id)));

    return { orderCode: order.orderCode, alreadyCompleted: false };
}

/**
 * Lets a vendor extend an unpaid storefront hold by N hours (e.g. buyer's bank app is down).
 */
export async function extendOrderReservation(
    ctx: SalesServiceContext,
    orderId: string,
    extraHours = 4,
) {
    const [order] = await db
        .select({
            id: orders.id,
            orderCode: orders.orderCode,
            fulfillmentStatus: orders.fulfillmentStatus,
            stockState: orders.stockState,
            reservationExpiresAt: orders.reservationExpiresAt,
        })
        .from(orders)
        .where(and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, orderId)));

    if (!order) {
        throw new SalesServiceError("NOT_FOUND", "Order was not found.");
    }
    if (
        order.fulfillmentStatus !== "UNFULFILLED" ||
        order.stockState !== "RESERVED"
    ) {
        throw new SalesServiceError(
            "INVALID_STATE",
            "Only pending reserved orders can have their hold extended.",
        );
    }

    const baseTime = Math.max(
        Date.now(),
        order.reservationExpiresAt ? order.reservationExpiresAt.getTime() : Date.now(),
    );
    const nextExpiry = new Date(baseTime + extraHours * 60 * 60 * 1000);

    await db
        .update(orders)
        .set({ reservationExpiresAt: nextExpiry })
        .where(and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)));

    await db.insert(auditLogs).values({
        vendorId: ctx.vendorId,
        actorUserId: ctx.userId,
        action: "ORDER_HOLD_EXTENDED",
        entityType: "ORDER",
        entityId: order.id,
        metadata: {
            orderCode: order.orderCode,
            extraHours,
            reservationExpiresAt: nextExpiry.toISOString(),
        },
    });

    return { id: order.id, reservationExpiresAt: nextExpiry };
}