import {
    and,
    asc,
    desc,
    eq,
    ilike,
    isNull,
    or,
    sql,
} from "drizzle-orm";
import { db } from "@/db";
import { financialAccounts, salesChannels } from "@/db/schema/identity";
import { customers, orderItems, orders } from "@/db/schema/sales";
import type { SalesQueryContext, SalesQueryRole } from "./queries";

export type CustomerFilterOption = "all" | "owes" | "repeat";
export type CustomerSortOption =
    | "recent"
    | "most_orders"
    | "highest_spend"
    | "highest_balance"
    | "name_az";

export interface ListCustomersFilters {
    search?: string;
    filter?: CustomerFilterOption;
    sort?: CustomerSortOption;
    limit?: number;
}

function canViewFinancials(role: SalesQueryRole): boolean {
    return role === "OWNER" || role === "ACCOUNTANT";
}

export async function listCustomers(
    ctx: SalesQueryContext,
    filters: ListCustomersFilters = {},
) {
    const showFinancials = canViewFinancials(ctx.role);
    const conditions = [
        eq(customers.vendorId, ctx.vendorId),
        isNull(customers.deletedAt),
    ];

    const trimmedSearch = filters.search?.trim();
    if (trimmedSearch) {
        const pattern = `%${trimmedSearch}%`;
        conditions.push(
            or(
                ilike(customers.name, pattern),
                ilike(customers.phone, pattern),
                ilike(customers.instagramHandle, pattern),
                ilike(customers.email, pattern),
            )!,
        );
    }

    const orderCountExpr = sql<number>`COUNT(${orders.id}) FILTER (WHERE ${orders.fulfillmentStatus} != 'CANCELLED')::int`;
    const lifetimeSpendExpr = sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' THEN ${orders.totalKobo} ELSE 0 END), 0)`;
    const outstandingExpr = sql<string>`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' AND ${orders.totalKobo} > ${orders.amountPaidKobo} THEN ${orders.totalKobo} - ${orders.amountPaidKobo} ELSE 0 END), 0)`;
    const lastOrderAtExpr = sql<Date | null>`MAX(${orders.orderedAt})`;

    const havingClause =
        filters.filter === "owes"
            ? sql`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' AND ${orders.totalKobo} > ${orders.amountPaidKobo} THEN ${orders.totalKobo} - ${orders.amountPaidKobo} ELSE 0 END), 0) > 0`
            : filters.filter === "repeat"
                ? sql`COUNT(${orders.id}) FILTER (WHERE ${orders.fulfillmentStatus} != 'CANCELLED') >= 2`
                : undefined;

    const effectiveSort: CustomerSortOption =
        filters.sort === "highest_spend" && !showFinancials
            ? "recent"
            : (filters.sort ?? "recent");

    const orderByClauses =
        effectiveSort === "most_orders"
            ? [desc(orderCountExpr), asc(customers.name)]
            : effectiveSort === "highest_spend"
                ? [desc(sql`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' THEN ${orders.totalKobo} ELSE 0 END), 0)`), asc(customers.name)]
                : effectiveSort === "highest_balance"
                    ? [desc(sql`COALESCE(SUM(CASE WHEN ${orders.fulfillmentStatus} != 'CANCELLED' AND ${orders.totalKobo} > ${orders.amountPaidKobo} THEN ${orders.totalKobo} - ${orders.amountPaidKobo} ELSE 0 END), 0)`), asc(customers.name)]
                    : effectiveSort === "name_az"
                        ? [asc(customers.name)]
                        : [desc(sql`COALESCE(MAX(${orders.orderedAt}), ${customers.updatedAt})`)];

    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 200);

    const listQuery = db
        .select({
            id: customers.id,
            name: customers.name,
            phone: customers.phone,
            instagramHandle: customers.instagramHandle,
            email: customers.email,
            defaultAddress: customers.defaultAddress,
            notes: customers.notes,
            createdAt: customers.createdAt,
            orderCount: orderCountExpr,
            lifetimeSpendKobo: lifetimeSpendExpr,
            outstandingKobo: outstandingExpr,
            lastOrderAt: lastOrderAtExpr,
        })
        .from(customers)
        .leftJoin(
            orders,
            and(
                eq(orders.vendorId, customers.vendorId),
                eq(orders.customerId, customers.id),
            ),
        )
        .where(and(...conditions))
        .groupBy(customers.id);

    const [rows, allSummaryRows, checkoutAccountRows] = await Promise.all([
        (havingClause ? listQuery.having(havingClause) : listQuery)
            .orderBy(...orderByClauses)
            .limit(limit),

        db
            .select({
                customerId: customers.id,
                orderCount: orderCountExpr,
                outstandingKobo: outstandingExpr,
            })
            .from(customers)
            .leftJoin(
                orders,
                and(
                    eq(orders.vendorId, customers.vendorId),
                    eq(orders.customerId, customers.id),
                ),
            )
            .where(
                and(eq(customers.vendorId, ctx.vendorId), isNull(customers.deletedAt)),
            )
            .groupBy(customers.id),

        db
            .select({
                name: financialAccounts.name,
                bankName: financialAccounts.bankName,
                accountNumber: financialAccounts.accountNumber,
            })
            .from(financialAccounts)
            .where(
                and(
                    eq(financialAccounts.vendorId, ctx.vendorId),
                    eq(financialAccounts.isActive, true),
                    eq(financialAccounts.type, "BANK"),
                ),
            )
            .orderBy(desc(financialAccounts.isDefaultCheckout))
            .limit(1),
    ]);

    let repeatBuyersCount = 0;
    let owesBalanceCount = 0;
    let totalOutstandingKobo = 0;

    for (const row of allSummaryRows) {
        if (row.orderCount >= 2) repeatBuyersCount += 1;
        const owed = Number(row.outstandingKobo ?? 0);
        if (owed > 0) {
            owesBalanceCount += 1;
            totalOutstandingKobo += owed;
        }
    }

    return {
        customers: rows.map((row) => ({
            id: row.id,
            name: row.name,
            phone: row.phone,
            instagramHandle: row.instagramHandle,
            email: row.email,
            defaultAddress: row.defaultAddress,
            notes: row.notes,
            createdAt: row.createdAt,
            orderCount: row.orderCount,
            lifetimeSpendKobo: showFinancials
                ? Number(row.lifetimeSpendKobo ?? 0)
                : null,
            outstandingKobo: Number(row.outstandingKobo ?? 0),
            lastOrderAt: row.lastOrderAt,
        })),
        summary: {
            totalCustomers: allSummaryRows.length,
            repeatBuyersCount,
            owesBalanceCount,
            totalOutstandingKobo: showFinancials ? totalOutstandingKobo : null,
        },
        defaultCheckoutAccount: checkoutAccountRows[0] ?? null,
    };
}

export async function getCustomerDetail(
    ctx: SalesQueryContext,
    customerId: string,
) {
    const showFinancials = canViewFinancials(ctx.role);

    const [customer] = await db
        .select({
            id: customers.id,
            name: customers.name,
            phone: customers.phone,
            instagramHandle: customers.instagramHandle,
            email: customers.email,
            defaultAddress: customers.defaultAddress,
            notes: customers.notes,
            createdAt: customers.createdAt,
            updatedAt: customers.updatedAt,
        })
        .from(customers)
        .where(
            and(
                eq(customers.vendorId, ctx.vendorId),
                eq(customers.id, customerId),
                isNull(customers.deletedAt),
            ),
        );

    if (!customer) return null;

    const [customerOrders, checkoutAccountRows] = await Promise.all([
        db
            .select({
                id: orders.id,
                orderCode: orders.orderCode,
                fulfillmentStatus: orders.fulfillmentStatus,
                paymentStatus: orders.paymentStatus,
                totalKobo: orders.totalKobo,
                amountPaidKobo: orders.amountPaidKobo,
                amountRefundedKobo: orders.amountRefundedKobo,
                orderedAt: orders.orderedAt,
                salesChannelName: salesChannels.name,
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
            .leftJoin(
                salesChannels,
                and(
                    eq(salesChannels.vendorId, orders.vendorId),
                    eq(salesChannels.id, orders.salesChannelId),
                ),
            )
            .where(
                and(
                    eq(orders.vendorId, ctx.vendorId),
                    eq(orders.customerId, customer.id),
                ),
            )
            .orderBy(desc(orders.orderedAt), desc(orders.createdAt))
            .limit(100),

        db
            .select({
                name: financialAccounts.name,
                bankName: financialAccounts.bankName,
                accountNumber: financialAccounts.accountNumber,
            })
            .from(financialAccounts)
            .where(
                and(
                    eq(financialAccounts.vendorId, ctx.vendorId),
                    eq(financialAccounts.isActive, true),
                    eq(financialAccounts.type, "BANK"),
                ),
            )
            .orderBy(desc(financialAccounts.isDefaultCheckout))
            .limit(1),
    ]);

    let validOrderCount = 0;
    let lifetimeSpendKobo = 0;
    let outstandingKobo = 0;

    const mappedOrders = customerOrders.map((o) => {
        const balanceDueKobo =
            o.fulfillmentStatus === "CANCELLED"
                ? 0
                : Math.max(0, o.totalKobo - o.amountPaidKobo);

        if (o.fulfillmentStatus !== "CANCELLED") {
            validOrderCount += 1;
            lifetimeSpendKobo += o.totalKobo;
            outstandingKobo += balanceDueKobo;
        }

        return {
            ...o,
            balanceDueKobo,
        };
    });

    return {
        customer,
        stats: {
            orderCount: validOrderCount,
            lifetimeSpendKobo: showFinancials ? lifetimeSpendKobo : null,
            outstandingKobo,
            lastOrderAt: mappedOrders[0]?.orderedAt ?? null,
        },
        orders: mappedOrders,
        defaultCheckoutAccount: checkoutAccountRows[0] ?? null,
    };
}