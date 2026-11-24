import { and, desc, eq, inArray, isNotNull, ne, sql, asc } from "drizzle-orm";
import { db } from "@/db";
import { deliveryZones, financialAccounts, vendors } from "@/db/schema/identity";
import { customers, orderItems, orders } from "@/db/schema/sales";
import { normalizeCustomerPhone } from "./constants";
import { releaseExpiredReservations } from "./storefront-service";
import {
    productPriceTiers,
    products,
    productVariants,
} from "@/db/schema/catalog";



/**
 * Public order tracking payload for /{slug}/track/{trackingToken}.
 * Never exposes internal cost prices, profit, or other customers' data.
 */
export async function getPublicOrderTracking(
    slug: string,
    trackingToken: string,
) {
    const [vendor] = await db
        .select({
            id: vendors.id,
            businessName: vendors.businessName,
            slug: vendors.slug,
            tagline: vendors.tagline,
            logoUrl: vendors.logoUrl,
            businessAddress: vendors.businessAddress,
            whatsappNumber: vendors.whatsappNumber,
            instagramHandle: vendors.instagramHandle,
            receiptFooterNote: vendors.receiptFooterNote,
        })
        .from(vendors)
        .where(eq(vendors.slug, slug.toLowerCase()));

    if (!vendor) return null;

    // Ensure expiry state is up to date before rendering
    await releaseExpiredReservations(vendor.id);

    const [header] = await db
        .select({
            order: {
                id: orders.id,
                orderCode: orders.orderCode,
                trackingToken: orders.trackingToken,
                fulfillmentMode: orders.fulfillmentMode,
                fulfillmentStatus: orders.fulfillmentStatus,
                paymentStatus: orders.paymentStatus,
                subtotalKobo: orders.subtotalKobo,
                discountKobo: orders.discountKobo,
                taxKobo: orders.taxKobo,
                deliveryFeeKobo: orders.deliveryFeeKobo,
                totalKobo: orders.totalKobo,
                amountPaidKobo: orders.amountPaidKobo,
                amountRefundedKobo: orders.amountRefundedKobo,
                deliveryZoneName: orders.deliveryZoneName,
                deliveryAddress: orders.deliveryAddress,
                riderName: orders.riderName,
                riderPhone: orders.riderPhone,
                riderFeeKobo: orders.riderFeeKobo,
                estimatedDeliveryNote: orders.estimatedDeliveryNote,
                reservationExpiresAt: orders.reservationExpiresAt,
                paymentClaimedAt: orders.paymentClaimedAt,
                paymentClaimedSenderName: orders.paymentClaimedSenderName,
                paymentClaimedBank: orders.paymentClaimedBank,
                paymentProofUrl: orders.paymentProofUrl,
                customerConfirmedDeliveryAt: orders.customerConfirmedDeliveryAt,
                cancelReason: orders.cancelReason,
                orderedAt: orders.orderedAt,
            },
            customer: {
                name: customers.name,
                phone: customers.phone,
            },
        })
        .from(orders)
        .innerJoin(
            customers,
            and(
                eq(customers.vendorId, orders.vendorId),
                eq(customers.id, orders.customerId),
            ),
        )
        .where(
            and(
                eq(orders.vendorId, vendor.id),
                eq(orders.trackingToken, trackingToken),
            ),
        );

    if (!header) return null;

    const [items, checkoutAccountRows] = await Promise.all([
        db
            .select({
                id: orderItems.id,
                itemNameSnapshot: orderItems.itemNameSnapshot,
                variantLabelSnapshot: orderItems.variantLabelSnapshot,
                unitLabelSnapshot: orderItems.unitLabelSnapshot,
                quantity: orderItems.quantity,
                unitPriceKobo: orderItems.unitPriceKobo,
                lineTotalKobo: orderItems.lineTotalKobo,
            })
            .from(orderItems)
            .where(
                and(
                    eq(orderItems.vendorId, vendor.id),
                    eq(orderItems.orderId, header.order.id),
                ),
            ),

        db
            .select({
                name: financialAccounts.name,
                bankName: financialAccounts.bankName,
                accountNumber: financialAccounts.accountNumber,
                isDefaultCheckout: financialAccounts.isDefaultCheckout,
            })
            .from(financialAccounts)
            .where(
                and(
                    eq(financialAccounts.vendorId, vendor.id),
                    eq(financialAccounts.isActive, true),
                    eq(financialAccounts.type, "BANK"),
                ),
            )
            .orderBy(desc(financialAccounts.isDefaultCheckout))
            .limit(1),
    ]);

    const checkoutAccount = checkoutAccountRows[0] ?? null;

    return {
        vendor: {
            businessName: vendor.businessName,
            slug: vendor.slug,
            tagline: vendor.tagline,
            logoUrl: vendor.logoUrl,
            businessAddress: vendor.businessAddress,
            whatsappNumber: vendor.whatsappNumber,
            instagramHandle: vendor.instagramHandle,
            receiptFooterNote: vendor.receiptFooterNote,
        },
        order: {
            ...header.order,
            balanceDueKobo: Math.max(
                0,
                header.order.totalKobo - header.order.amountPaidKobo,
            ),
        },
        customer: header.customer,
        items,
        checkoutAccount,
    };
}

/**
 * Lets a buyer who lost their browser tab find their tracking link
 * using their order code + phone number.
 */
export async function lookupPublicOrderToken(
    slug: string,
    orderCode: string,
    rawPhone: string,
): Promise<string | null> {
    const normalizedPhone = normalizeCustomerPhone(rawPhone);
    if (!normalizedPhone) return null;

    const [vendor] = await db
        .select({ id: vendors.id })
        .from(vendors)
        .where(eq(vendors.slug, slug.toLowerCase()));

    if (!vendor) return null;

    const rows = await db
        .select({
            trackingToken: orders.trackingToken,
            customerPhone: customers.phone,
        })
        .from(orders)
        .innerJoin(
            customers,
            and(
                eq(customers.vendorId, orders.vendorId),
                eq(customers.id, orders.customerId),
            ),
        )
        .where(
            and(
                eq(orders.vendorId, vendor.id),
                sql`upper(${orders.orderCode}) = upper(${orderCode.trim()})`,
            ),
        )
        .limit(5);

    const inputLast10 = normalizedPhone.replace(/\D/g, "").slice(-10);
    if (inputLast10.length < 7) return null;

    const matched = rows.find((r) => {
        const storedDigits = (r.customerPhone ?? "").replace(/\D/g, "");
        return storedDigits.slice(-10) === inputLast10;
    });

    return matched?.trackingToken ?? null;
}

/**
 * Fetches storefront orders where the buyer submitted payment proof
 * and the vendor hasn't confirmed full payment yet (for the /orders alert banner).
 */
export async function listPendingPaymentClaims(vendorId: string) {
    return db
        .select({
            id: orders.id,
            orderCode: orders.orderCode,
            customerName: customers.name,
            customerPhone: customers.phone,
            totalKobo: orders.totalKobo,
            amountPaidKobo: orders.amountPaidKobo,
            paymentClaimedAt: orders.paymentClaimedAt,
            paymentClaimedSenderName: orders.paymentClaimedSenderName,
            paymentClaimedBank: orders.paymentClaimedBank,
            paymentProofUrl: orders.paymentProofUrl,
        })
        .from(orders)
        .innerJoin(
            customers,
            and(
                eq(customers.vendorId, orders.vendorId),
                eq(customers.id, orders.customerId),
            ),
        )
        .where(
            and(
                eq(orders.vendorId, vendorId),
                isNotNull(orders.paymentClaimedAt),
                ne(orders.fulfillmentStatus, "CANCELLED"),
                inArray(orders.paymentStatus, ["UNPAID", "PART_PAID"]),
            ),
        )
        .orderBy(desc(orders.paymentClaimedAt))
        .limit(20);
}
/**
 * Full interactive storefront payload for /{slug}.
 * Runs lazy reservation expiry first so buyers always see real available stock.
 */
export async function getStorefrontCheckoutCatalog(slug: string) {
    const [vendor] = await db
        .select({
            id: vendors.id,
            businessName: vendors.businessName,
            slug: vendors.slug,
            tagline: vendors.tagline,
            logoUrl: vendors.logoUrl,
            businessAddress: vendors.businessAddress,
            whatsappNumber: vendors.whatsappNumber,
            instagramHandle: vendors.instagramHandle,
            fulfillmentModes: vendors.fulfillmentModes,
        })
        .from(vendors)
        .where(eq(vendors.slug, slug.toLowerCase()));

    if (!vendor) return null;

    await releaseExpiredReservations(vendor.id);

    const [productRows, variantRows, tierRows, zoneRows] = await Promise.all([
        db
            .select({
                id: products.id,
                name: products.name,
                description: products.description,
                imageUrl: products.imageUrl,
                unit: products.unit,
            })
            .from(products)
            .where(
                and(eq(products.vendorId, vendor.id), eq(products.status, "ACTIVE")),
            )
            .orderBy(asc(products.name)),

        db
            .select({
                id: productVariants.id,
                productId: productVariants.productId,
                label: productVariants.label,
                isDefault: productVariants.isDefault,
                sellingPriceKobo: productVariants.sellingPriceKobo,
                trackStock: productVariants.trackStock,
                allowBackorder: productVariants.allowBackorder,
                stockQuantity: productVariants.stockQuantity,
                reservedQuantity: productVariants.reservedQuantity,
            })
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, vendor.id),
                    eq(productVariants.isActive, true),
                ),
            )
            .orderBy(desc(productVariants.isDefault), asc(productVariants.label)),

        db
            .select({
                variantId: productPriceTiers.variantId,
                minQty: productPriceTiers.minQty,
                unitPriceKobo: productPriceTiers.unitPriceKobo,
                label: productPriceTiers.label,
            })
            .from(productPriceTiers)
            .where(eq(productPriceTiers.vendorId, vendor.id))
            .orderBy(asc(productPriceTiers.minQty)),

        db
            .select({
                id: deliveryZones.id,
                name: deliveryZones.name,
                feeKobo: deliveryZones.feeKobo,
            })
            .from(deliveryZones)
            .where(
                and(
                    eq(deliveryZones.vendorId, vendor.id),
                    eq(deliveryZones.isActive, true),
                ),
            )
            .orderBy(asc(deliveryZones.name)),
    ]);

    const tiersByVariant = new Map<
        string,
        Array<{ minQty: number; unitPriceKobo: number; label: string | null }>
    >();
    for (const t of tierRows) {
        const list = tiersByVariant.get(t.variantId) ?? [];
        list.push({ minQty: t.minQty, unitPriceKobo: t.unitPriceKobo, label: t.label });
        tiersByVariant.set(t.variantId, list);
    }

    const variantsByProduct = new Map<
        string,
        Array<{
            id: string;
            label: string;
            isDefault: boolean;
            sellingPriceKobo: number;
            trackStock: boolean;
            allowBackorder: boolean;
            availableQuantity: number;
            isSoldOut: boolean;
            priceTiers: Array<{
                minQty: number;
                unitPriceKobo: number;
                label: string | null;
            }>;
        }>
    >();

    for (const v of variantRows) {
        const availableQuantity = v.stockQuantity - v.reservedQuantity;
        const isSoldOut = v.trackStock && !v.allowBackorder && availableQuantity <= 0;
        const list = variantsByProduct.get(v.productId) ?? [];
        list.push({
            id: v.id,
            label: v.label,
            isDefault: v.isDefault,
            sellingPriceKobo: v.sellingPriceKobo,
            trackStock: v.trackStock,
            allowBackorder: v.allowBackorder,
            availableQuantity,
            isSoldOut,
            priceTiers: tiersByVariant.get(v.id) ?? [],
        });
        variantsByProduct.set(v.productId, list);
    }

    const catalogProducts = productRows
        .map((p) => {
            const variants = variantsByProduct.get(p.id) ?? [];
            if (variants.length === 0) return null;
            const prices = variants.map((v) => v.sellingPriceKobo);
            return {
                ...p,
                variants,
                isSimpleProduct:
                    variants.length === 1 &&
                    (variants[0].isDefault || variants[0].label === "Default"),
                minSellingPriceKobo: Math.min(...prices),
                maxSellingPriceKobo: Math.max(...prices),
            };
        })
        .filter((p): p is NonNullable<typeof p> => p !== null);

    return {
        vendor,
        deliveryZones: zoneRows,
        products: catalogProducts,
    };
}