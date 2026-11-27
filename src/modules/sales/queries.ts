import {
    and,
    asc,
    desc,
    eq,
    gte,
    ilike,
    inArray,
    isNotNull,
    isNull,
    lte,
    ne,
    or,
    sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
    deliveryZones,
    financialAccounts,
    salesChannels,
    vendors,
} from "@/db/schema/identity";
import {
    productPriceTiers,
    products,
    productVariants,
} from "@/db/schema/catalog";
import {
    customers,
    discounts,
    orderItems,
    orders,
} from "@/db/schema/sales";
import { ledgerEntries } from "@/db/schema/finance";
import type { FulfillmentStatus, PaymentStatus } from "./constants";

export type SalesQueryRole = "OWNER" | "STAFF" | "ACCOUNTANT";

export interface SalesQueryContext {
    vendorId: string;
    role: SalesQueryRole;
}

export interface ListOrdersFilters {
    search?: string;
    paymentStatus?: PaymentStatus | "ALL";
    fulfillmentStatus?: FulfillmentStatus | "ALL";
    from?: Date;
    to?: Date;
    sort?: OrderSortOption;
    limit?: number;
    offset?: number;
}

export type OrderSortOption =
    | "newest"
    | "oldest"
    | "highest_total"
    | "lowest_total"
    | "highest_balance"
    | "lowest_balance"
    | "customer_az"
    | "customer_za";

function canViewFinancials(role: SalesQueryRole): boolean {
    return role === "OWNER" || role === "ACCOUNTANT";
}

export async function listOrders(
    ctx: SalesQueryContext,
    filters: ListOrdersFilters = {},
) {
    const conditions = [eq(orders.vendorId, ctx.vendorId)];

    if (filters.paymentStatus && filters.paymentStatus !== "ALL") {
        conditions.push(eq(orders.paymentStatus, filters.paymentStatus));
    }
    if (filters.fulfillmentStatus && filters.fulfillmentStatus !== "ALL") {
        conditions.push(eq(orders.fulfillmentStatus, filters.fulfillmentStatus));
    }
    if (filters.from) {
        conditions.push(gte(orders.orderedAt, filters.from));
    }
    if (filters.to) {
        conditions.push(lte(orders.orderedAt, filters.to));
    }

    const trimmedSearch = filters.search?.trim();
    if (trimmedSearch) {
        const pattern = `%${trimmedSearch}%`;
        conditions.push(
            or(
                ilike(orders.orderCode, pattern),
                ilike(customers.name, pattern),
                ilike(customers.phone, pattern),
                sql`EXISTS (
          SELECT 1 FROM ${orderItems}
          WHERE ${orderItems.vendorId} = ${orders.vendorId}
            AND ${orderItems.orderId} = ${orders.id}
            AND ${orderItems.itemNameSnapshot} ILIKE ${pattern}
        )`,
            )!,
        );
    }

    const orderByClauses =
        filters.sort === "oldest"
            ? [asc(orders.orderedAt), asc(orders.createdAt)]
            : filters.sort === "highest_total"
                ? [desc(orders.totalKobo), desc(orders.orderedAt)]
                : filters.sort === "lowest_total"
                    ? [asc(orders.totalKobo), desc(orders.orderedAt)]
                    : filters.sort === "highest_balance"
                        ? [
                            desc(sql`${orders.totalKobo} - ${orders.amountPaidKobo}`),
                            desc(orders.orderedAt),
                        ]
                        : filters.sort === "lowest_balance"
                            ? [
                                asc(sql`${orders.totalKobo} - ${orders.amountPaidKobo}`),
                                desc(orders.orderedAt),
                            ]
                            : filters.sort === "customer_az"
                                ? [asc(customers.name), desc(orders.orderedAt)]
                                : filters.sort === "customer_za"
                                    ? [desc(customers.name), desc(orders.orderedAt)]
                                    : [desc(orders.orderedAt), desc(orders.createdAt)];

    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    const offset = Math.max(0, filters.offset ?? 0);

    const [rows, summaryRows, filteredCountRows] = await Promise.all([
        db
            .select({
                id: orders.id,
                orderCode: orders.orderCode,
                customerId: orders.customerId,
                customerName: customers.name,
                customerPhone: customers.phone,
                salesChannelName: salesChannels.name,
                fulfillmentMode: orders.fulfillmentMode,
                paymentStatus: orders.paymentStatus,
                fulfillmentStatus: orders.fulfillmentStatus,
                stockState: orders.stockState,
                totalKobo: orders.totalKobo,
                amountPaidKobo: orders.amountPaidKobo,
                amountRefundedKobo: orders.amountRefundedKobo,
                deliveryZoneName: orders.deliveryZoneName,
                deliveryFeeKobo: orders.deliveryFeeKobo,
                deliveryAddress: orders.deliveryAddress,
                riderName: orders.riderName,
                riderPhone: orders.riderPhone,
                riderFeeKobo: orders.riderFeeKobo,
                estimatedDeliveryNote: orders.estimatedDeliveryNote,
                updatedAt: orders.updatedAt,
                orderedAt: orders.orderedAt,
                paymentDueDate: orders.paymentDueDate,
                itemCount: sql<number>`(
          SELECT COALESCE(SUM(${orderItems.quantity}), 0)::int
          FROM ${orderItems}
          WHERE ${orderItems.vendorId} = ${orders.vendorId}
            AND ${orderItems.orderId} = ${orders.id}
        )`,
                itemsPreview: sql<string>`(
          SELECT COALESCE(
            string_agg(${orderItems.quantity}::text || '× ' || ${orderItems.itemNameSnapshot}, ', '),
            ''
          )
          FROM ${orderItems}
          WHERE ${orderItems.vendorId} = ${orders.vendorId}
            AND ${orderItems.orderId} = ${orders.id}
        )`,
            })
            .from(orders)
            .innerJoin(
                customers,
                and(
                    eq(customers.vendorId, orders.vendorId),
                    eq(customers.id, orders.customerId),
                ),
            )
            .leftJoin(
                salesChannels,
                and(
                    eq(salesChannels.vendorId, orders.vendorId),
                    eq(salesChannels.id, orders.salesChannelId),
                ),
            )
            .where(and(...conditions))
            .orderBy(...orderByClauses)
            .limit(limit)
            .offset(offset),

        db
            .select({
                totalOrders: sql<number>`COUNT(*)::int`,
                unfulfilledCount: sql<number>`COUNT(*) FILTER (WHERE ${orders.fulfillmentStatus} = 'UNFULFILLED')::int`,
                dispatchedCount: sql<number>`COUNT(*) FILTER (WHERE ${orders.fulfillmentStatus} = 'DISPATCHED')::int`,
                unpaidOrPartPaidCount: sql<number>`COUNT(*) FILTER (WHERE ${orders.fulfillmentStatus} != 'CANCELLED' AND ${orders.paymentStatus} IN ('UNPAID', 'PART_PAID'))::int`,
                outstandingKobo: sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' AND ${orders.totalKobo} > ${orders.amountPaidKobo} THEN ${orders.totalKobo} - ${orders.amountPaidKobo} ELSE 0 END), 0)`,
                totalSalesKobo: sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' THEN ${orders.totalKobo} ELSE 0 END), 0)`,
            })
            .from(orders)
            .where(eq(orders.vendorId, ctx.vendorId)),

        db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(orders)
            .innerJoin(
                customers,
                and(
                    eq(customers.vendorId, orders.vendorId),
                    eq(customers.id, orders.customerId),
                ),
            )
            .where(and(...conditions)),
    ]);

    const showMoneySummary = canViewFinancials(ctx.role);
    const rawSummary = summaryRows[0];

    return {
        filteredCount: filteredCountRows[0]?.count ?? 0,
        pageSize: limit,
        orders: rows.map((row) => ({
            ...row,
            balanceDueKobo: Math.max(0, row.totalKobo - row.amountPaidKobo),
        })),
        summary: {
            totalOrders: rawSummary?.totalOrders ?? 0,
            unfulfilledCount: rawSummary?.unfulfilledCount ?? 0,
            dispatchedCount: rawSummary?.dispatchedCount ?? 0,
            unpaidOrPartPaidCount: rawSummary?.unpaidOrPartPaidCount ?? 0,
            outstandingKobo: showMoneySummary
                ? Number(rawSummary?.outstandingKobo ?? 0)
                : null,
            totalSalesKobo: showMoneySummary
                ? Number(rawSummary?.totalSalesKobo ?? 0)
                : null,
        },
    };
}

export async function getOrderDetail(ctx: SalesQueryContext, orderId: string) {
    const [header] = await db
        .select({
            order: orders,
            customer: {
                id: customers.id,
                name: customers.name,
                phone: customers.phone,
                instagramHandle: customers.instagramHandle,
                email: customers.email,
                defaultAddress: customers.defaultAddress,
            },
            salesChannel: {
                id: salesChannels.id,
                name: salesChannels.name,
            },
            vendor: {
                businessName: vendors.businessName,
                tagline: vendors.tagline,
                slug: vendors.slug,
                logoUrl: vendors.logoUrl,
                businessAddress: vendors.businessAddress,
                whatsappNumber: vendors.whatsappNumber,
                instagramHandle: vendors.instagramHandle,
                receiptFooterNote: vendors.receiptFooterNote,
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
        .innerJoin(vendors, eq(vendors.id, orders.vendorId))
        .leftJoin(
            salesChannels,
            and(
                eq(salesChannels.vendorId, orders.vendorId),
                eq(salesChannels.id, orders.salesChannelId),
            ),
        )
        .where(and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, orderId)));

    if (!header) return null;

    const [items, payments] = await Promise.all([
        db
            .select({
                id: orderItems.id,
                variantId: orderItems.variantId,
                itemNameSnapshot: orderItems.itemNameSnapshot,
                variantLabelSnapshot: orderItems.variantLabelSnapshot,
                unitLabelSnapshot: orderItems.unitLabelSnapshot,
                quantity: orderItems.quantity,
                unitPriceKobo: orderItems.unitPriceKobo,
                unitCostKobo: orderItems.unitCostKobo,
                discountKobo: orderItems.discountKobo,
                lineTotalKobo: orderItems.lineTotalKobo,
            })
            .from(orderItems)
            .where(
                and(
                    eq(orderItems.vendorId, ctx.vendorId),
                    eq(orderItems.orderId, orderId),
                ),
            ),

        db
            .select({
                id: ledgerEntries.id,
                accountId: ledgerEntries.accountId,
                accountName: financialAccounts.name,
                direction: ledgerEntries.direction,
                entryType: ledgerEntries.entryType,
                amountKobo: ledgerEntries.amountKobo,
                paymentMethod: ledgerEntries.paymentMethod,
                reference: ledgerEntries.reference,
                note: ledgerEntries.note,
                occurredAt: ledgerEntries.occurredAt,
            })
            .from(ledgerEntries)
            .innerJoin(
                financialAccounts,
                and(
                    eq(financialAccounts.vendorId, ledgerEntries.vendorId),
                    eq(financialAccounts.id, ledgerEntries.accountId),
                ),
            )
            .where(
                and(
                    eq(ledgerEntries.vendorId, ctx.vendorId),
                    eq(ledgerEntries.orderId, orderId),
                    inArray(ledgerEntries.entryType, ["ORDER_PAYMENT", "ORDER_REFUND"]),
                ),
            )
            .orderBy(desc(ledgerEntries.occurredAt), desc(ledgerEntries.createdAt)),
    ]);

    const showFinancials = canViewFinancials(ctx.role);

    let costedRevenueKobo = 0;
    let totalCogsKobo = 0;
    let missingCostItemCount = 0;

    for (const item of items) {
        if (item.unitCostKobo === null) {
            missingCostItemCount += 1;
        } else {
            costedRevenueKobo += item.lineTotalKobo;
            totalCogsKobo += item.unitCostKobo * item.quantity;
        }
    }

    const isCancelled = header.order.fulfillmentStatus === "CANCELLED";

    // Only attribute order-level discount and refunds against profit when all items have costs set.
    // Cancelled orders have no product profit (stock was restored or never deducted).
    const estimatedProfitKobo =
        !showFinancials ||
            isCancelled ||
            items.length === 0 ||
            missingCostItemCount === items.length
            ? null
            : costedRevenueKobo -
            totalCogsKobo -
            (missingCostItemCount === 0
                ? header.order.discountKobo + header.order.amountRefundedKobo
                : 0);

    return {
        order: {
            ...header.order,
            balanceDueKobo: Math.max(
                0,
                header.order.totalKobo - header.order.amountPaidKobo,
            ),
            refundableKobo: Math.max(
                0,
                header.order.amountPaidKobo - header.order.amountRefundedKobo,
            ),
        },
        customer: header.customer,
        salesChannel: header.salesChannel?.id ? header.salesChannel : null,
        vendor: header.vendor,
        items: items.map((item) => ({
            ...item,
            unitCostKobo: showFinancials ? item.unitCostKobo : null,
        })),
        payments,
        profitSummary: showFinancials
            ? {
                estimatedProfitKobo,
                totalCogsKobo:
                    isCancelled || missingCostItemCount === items.length
                        ? null
                        : totalCogsKobo,
                missingCostItemCount,
            }
            : null,
    };
}

export async function getOrderFormOptions(vendorId: string) {
    const now = new Date();

    const [
        variantRows,
        tierRows,
        accountRows,
        channelRows,
        zoneRows,
        discountRows,
        recentCustomers,
    ] = await Promise.all([
        db
            .select({
                variantId: productVariants.id,
                productId: products.id,
                productName: products.name,
                productType: products.type,
                unit: products.unit,
                imageUrl: products.imageUrl,
                variantLabel: productVariants.label,
                sku: productVariants.sku,
                sellingPriceKobo: productVariants.sellingPriceKobo,
                trackStock: productVariants.trackStock,
                allowBackorder: productVariants.allowBackorder,
                stockQuantity: productVariants.stockQuantity,
                reservedQuantity: productVariants.reservedQuantity,
            })
            .from(productVariants)
            .innerJoin(
                products,
                and(
                    eq(products.vendorId, productVariants.vendorId),
                    eq(products.id, productVariants.productId),
                ),
            )
            .where(
                and(
                    eq(productVariants.vendorId, vendorId),
                    eq(productVariants.isActive, true),
                    eq(products.status, "ACTIVE"),
                ),
            )
            .orderBy(asc(products.name), asc(productVariants.label)),

        db
            .select({
                variantId: productPriceTiers.variantId,
                minQty: productPriceTiers.minQty,
                unitPriceKobo: productPriceTiers.unitPriceKobo,
                label: productPriceTiers.label,
            })
            .from(productPriceTiers)
            .where(eq(productPriceTiers.vendorId, vendorId))
            .orderBy(asc(productPriceTiers.minQty)),

        db
            .select({
                id: financialAccounts.id,
                name: financialAccounts.name,
                type: financialAccounts.type,
                bankName: financialAccounts.bankName,
                accountNumber: financialAccounts.accountNumber,
                isDefaultCheckout: financialAccounts.isDefaultCheckout,
            })
            .from(financialAccounts)
            .where(
                and(
                    eq(financialAccounts.vendorId, vendorId),
                    eq(financialAccounts.isActive, true),
                ),
            )
            .orderBy(
                desc(financialAccounts.isDefaultCheckout),
                asc(financialAccounts.name),
            ),

        db
            .select({
                id: salesChannels.id,
                name: salesChannels.name,
                slug: salesChannels.slug,
            })
            .from(salesChannels)
            .where(
                and(
                    eq(salesChannels.vendorId, vendorId),
                    eq(salesChannels.isActive, true),
                ),
            )
            .orderBy(asc(salesChannels.name)),

        db
            .select({
                id: deliveryZones.id,
                name: deliveryZones.name,
                feeKobo: deliveryZones.feeKobo,
            })
            .from(deliveryZones)
            .where(
                and(
                    eq(deliveryZones.vendorId, vendorId),
                    eq(deliveryZones.isActive, true),
                ),
            )
            .orderBy(asc(deliveryZones.name)),

        db
            .select({
                id: discounts.id,
                name: discounts.name,
                code: discounts.code,
                type: discounts.type,
                value: discounts.value,
                minOrderKobo: discounts.minOrderKobo,
            })
            .from(discounts)
            .where(
                and(
                    eq(discounts.vendorId, vendorId),
                    eq(discounts.isActive, true),
                    lte(discounts.startsAt, now),
                    or(isNull(discounts.endsAt), gte(discounts.endsAt, now)),
                    or(
                        isNull(discounts.maxUses),
                        ne(discounts.usedCount, discounts.maxUses),
                    ),
                ),
            )
            .orderBy(asc(discounts.name)),

        db
            .select({
                id: customers.id,
                name: customers.name,
                phone: customers.phone,
                instagramHandle: customers.instagramHandle,
                defaultAddress: customers.defaultAddress,
            })
            .from(customers)
            .where(
                and(eq(customers.vendorId, vendorId), isNull(customers.deletedAt)),
            )
            .orderBy(desc(customers.updatedAt))
            .limit(50),
    ]);

    const tiersByVariant = new Map<
        string,
        Array<{ minQty: number; unitPriceKobo: number; label: string | null }>
    >();
    for (const tier of tierRows) {
        const list = tiersByVariant.get(tier.variantId) ?? [];
        list.push({
            minQty: tier.minQty,
            unitPriceKobo: tier.unitPriceKobo,
            label: tier.label,
        });
        tiersByVariant.set(tier.variantId, list);
    }

    return {
        variants: variantRows.map((v) => ({
            ...v,
            availableQuantity: v.stockQuantity - v.reservedQuantity,
            priceTiers: tiersByVariant.get(v.variantId) ?? [],
        })),
        accounts: accountRows,
        salesChannels: channelRows,
        deliveryZones: zoneRows,
        discounts: discountRows,
        customers: recentCustomers,
    };
}

export async function searchCustomers(
    vendorId: string,
    query: string,
    limit = 20,
) {
    const trimmed = query.trim();
    const baseWhere = and(
        eq(customers.vendorId, vendorId),
        isNull(customers.deletedAt),
    );

    const whereClause = trimmed
        ? and(
            baseWhere,
            or(
                ilike(customers.name, `%${trimmed}%`),
                ilike(customers.phone, `%${trimmed}%`),
                ilike(customers.instagramHandle, `%${trimmed}%`),
            ),
        )
        : baseWhere;

    return db
        .select({
            id: customers.id,
            name: customers.name,
            phone: customers.phone,
            instagramHandle: customers.instagramHandle,
            defaultAddress: customers.defaultAddress,
        })
        .from(customers)
        .where(whereClause)
        .orderBy(asc(customers.name))
        .limit(Math.min(Math.max(limit, 1), 50));
}

export async function getRecentRiders(vendorId: string, limit = 10) {
    const rows = await db
        .select({
            riderName: orders.riderName,
            riderPhone: orders.riderPhone,
            lastUsedAt: sql<Date>`MAX(${orders.updatedAt})`,
        })
        .from(orders)
        .where(
            and(
                eq(orders.vendorId, vendorId),
                or(isNotNull(orders.riderName), isNotNull(orders.riderPhone)),
            ),
        )
        .groupBy(orders.riderName, orders.riderPhone)
        .orderBy(desc(sql`MAX(${orders.updatedAt})`))
        .limit(limit);

    return rows.filter((r) => r.riderName || r.riderPhone);
}

export async function getOrderInsights(
    ctx: SalesQueryContext,
    range: { from?: Date; to?: Date } = {},
) {
    if (!canViewFinancials(ctx.role)) {
        return null;
    }

    const baseConditions = [eq(orders.vendorId, ctx.vendorId)];
    if (range.from) baseConditions.push(gte(orders.orderedAt, range.from));
    if (range.to) baseConditions.push(lte(orders.orderedAt, range.to));

    const dayExpr = sql<string>`to_char(${orders.orderedAt} AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD')`;

    const [dailyRows, statusRows, channelRows, totalsRows] = await Promise.all([
        db
            .select({
                day: dayExpr,
                orderCount: sql<number>`COUNT(*)::int`,
                salesKobo: sql<string>`COALESCE(SUM(${orders.totalKobo}), 0)`,
                collectedKobo: sql<string>`COALESCE(SUM(${orders.amountPaidKobo} - ${orders.amountRefundedKobo}), 0)`,
            })
            .from(orders)
            .where(and(...baseConditions, ne(orders.fulfillmentStatus, "CANCELLED")))
            .groupBy(dayExpr)
            .orderBy(asc(dayExpr)),

        db
            .select({
                status: orders.fulfillmentStatus,
                count: sql<number>`COUNT(*)::int`,
            })
            .from(orders)
            .where(and(...baseConditions))
            .groupBy(orders.fulfillmentStatus),

        db
            .select({
                channelName: sql<string>`COALESCE(${salesChannels.name}, 'Direct / Unassigned')`,
                orderCount: sql<number>`COUNT(*)::int`,
                salesKobo: sql<string>`COALESCE(SUM(${orders.totalKobo}), 0)`,
            })
            .from(orders)
            .leftJoin(
                salesChannels,
                and(
                    eq(salesChannels.vendorId, orders.vendorId),
                    eq(salesChannels.id, orders.salesChannelId),
                ),
            )
            .where(and(...baseConditions, ne(orders.fulfillmentStatus, "CANCELLED")))
            .groupBy(salesChannels.name)
            .orderBy(desc(sql`COALESCE(SUM(${orders.totalKobo}), 0)`)),

        db
            .select({
                validOrderCount: sql<number>`COUNT(*) FILTER (WHERE ${orders.fulfillmentStatus} != 'CANCELLED')::int`,
                cancelledCount: sql<number>`COUNT(*) FILTER (WHERE ${orders.fulfillmentStatus} = 'CANCELLED')::int`,
                totalSalesKobo: sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' THEN ${orders.totalKobo} ELSE 0 END), 0)`,
                totalCollectedKobo: sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' THEN ${orders.amountPaidKobo} ELSE 0 END), 0)`,
                totalRefundedKobo: sql<string>`COALESCE(SUM(${orders.amountRefundedKobo}), 0)`,
                outstandingKobo: sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' AND ${orders.totalKobo} > ${orders.amountPaidKobo} THEN ${orders.totalKobo} - ${orders.amountPaidKobo} ELSE 0 END), 0)`,
            })
            .from(orders)
            .where(and(...baseConditions)),
    ]);

    const raw = totalsRows[0];
    const validOrderCount = raw?.validOrderCount ?? 0;
    const totalSalesKobo = Number(raw?.totalSalesKobo ?? 0);

    return {
        summary: {
            validOrderCount,
            cancelledCount: raw?.cancelledCount ?? 0,
            totalSalesKobo,
            totalCollectedKobo: Number(raw?.totalCollectedKobo ?? 0),
            totalRefundedKobo: Number(raw?.totalRefundedKobo ?? 0),
            outstandingKobo: Number(raw?.outstandingKobo ?? 0),
            averageOrderValueKobo:
                validOrderCount > 0 ? Math.round(totalSalesKobo / validOrderCount) : 0,
        },
        dailyTrend: dailyRows.map((r) => ({
            day: r.day,
            orderCount: r.orderCount,
            salesKobo: Number(r.salesKobo),
            collectedKobo: Number(r.collectedKobo),
        })),
        statusBreakdown: statusRows,
        channelBreakdown: channelRows.map((r) => ({
            channelName: r.channelName,
            orderCount: r.orderCount,
            salesKobo: Number(r.salesKobo),
        })),
    };
}