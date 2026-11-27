import { and, asc, count, desc, eq, gte, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
    bills,
    customers,
    financialAccounts,
    ledgerEntries,
    orders,
    products,
    salesChannels,
    spendCategories,
    vendors,
} from "@/db/schema";
import { canViewCostPrices, type VendorMemberRole } from "@/modules/products/constants";
import { listProducts } from "@/modules/products/queries";

function safeIntegerFromDatabase(value: string): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) {
        throw new Error("A financial total exceeds the supported safe integer range.");
    }
    return parsed;
}

function currentLagosMonthBounds(now: Date) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
    }).formatToParts(now);
    const year = Number(parts.find((part) => part.type === "year")?.value);
    const month = Number(parts.find((part) => part.type === "month")?.value);
    const lagosOffsetMs = 60 * 60 * 1000;

    return {
        from: new Date(Date.UTC(year, month - 1, 1) - lagosOffsetMs),
        to: new Date(Date.UTC(year, month, 1) - lagosOffsetMs),
    };
}

export async function getWorkspaceOverview(
    vendorId: string,
    role: VendorMemberRole,
) {
    const canViewFinancials = canViewCostPrices(role);
    const { from: monthStart, to: nextMonthStart } =
        currentLagosMonthBounds(new Date());
    const [
        accounts,
        accountLedgerBalances,
        monthlyMoney,
        receivablesResult,
        payablesResult,
        channelsCountResult,
        categoriesCountResult,
        productsCountResult,
        ordersCountResult,
        recentOrders,
    ] = await Promise.all([
        canViewFinancials
            ? db
                .select({
                    id: financialAccounts.id,
                    name: financialAccounts.name,
                    type: financialAccounts.type,
                    bankName: financialAccounts.bankName,
                    accountNumber: financialAccounts.accountNumber,
                    openingBalanceKobo: financialAccounts.openingBalanceKobo,
                    isDefaultCheckout: financialAccounts.isDefaultCheckout,
                })
                .from(financialAccounts)
                .where(
                    and(
                        eq(financialAccounts.vendorId, vendorId),
                        eq(financialAccounts.isActive, true),
                    ),
                )
                .orderBy(asc(financialAccounts.createdAt))
            : Promise.resolve([]),

        canViewFinancials
            ? db
                .select({
                    accountId: ledgerEntries.accountId,
                    balanceDeltaKobo: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'IN' then ${ledgerEntries.amountKobo} else -${ledgerEntries.amountKobo} end), 0)::text`,
                })
                .from(ledgerEntries)
                .where(eq(ledgerEntries.vendorId, vendorId))
                .groupBy(ledgerEntries.accountId)
            : Promise.resolve([]),

        canViewFinancials
            ? db
                .select({
                    moneyInKobo: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'IN' then ${ledgerEntries.amountKobo} else 0 end), 0)::text`,
                    moneyOutKobo: sql<string>`coalesce(sum(case when ${ledgerEntries.direction} = 'OUT' then ${ledgerEntries.amountKobo} else 0 end), 0)::text`,
                })
                .from(ledgerEntries)
                .where(
                    and(
                        eq(ledgerEntries.vendorId, vendorId),
                        gte(ledgerEntries.occurredAt, monthStart),
                        lt(ledgerEntries.occurredAt, nextMonthStart),
                        ne(ledgerEntries.entryType, "ACCOUNT_TRANSFER"),
                        ne(ledgerEntries.entryType, "BALANCE_ADJUSTMENT"),
                    ),
                )
            : Promise.resolve([]),

        canViewFinancials
            ? db
                .select({
                    total: sql<string>`coalesce(sum(greatest(${orders.totalKobo} - ${orders.amountPaidKobo}, 0)), 0)::text`,
                })
                .from(orders)
                .where(
                    and(
                        eq(orders.vendorId, vendorId),
                        ne(orders.fulfillmentStatus, "CANCELLED"),
                    ),
                )
            : Promise.resolve([]),

        canViewFinancials
            ? db
                .select({
                    total: sql<string>`coalesce(sum(greatest(${bills.totalKobo} - ${bills.amountPaidKobo}, 0)), 0)::text`,
                })
                .from(bills)
                .where(
                    and(
                        eq(bills.vendorId, vendorId),
                        ne(bills.status, "CANCELLED"),
                    ),
                )
            : Promise.resolve([]),

        db
            .select({ total: count() })
            .from(salesChannels)
            .where(
                and(
                    eq(salesChannels.vendorId, vendorId),
                    eq(salesChannels.isActive, true),
                ),
            ),

        db
            .select({ total: count() })
            .from(spendCategories)
            .where(
                and(
                    eq(spendCategories.vendorId, vendorId),
                    eq(spendCategories.isActive, true),
                ),
            ),

        db
            .select({ total: count() })
            .from(products)
            .where(
                and(eq(products.vendorId, vendorId), eq(products.status, "ACTIVE")),
            ),

        db
            .select({ total: count() })
            .from(orders)
            .where(eq(orders.vendorId, vendorId)),

        canViewFinancials
            ? db
                .select({
                    id: orders.id,
                    orderCode: orders.orderCode,
                    customerName: customers.name,
                    totalKobo: orders.totalKobo,
                    paymentStatus: orders.paymentStatus,
                    createdAt: orders.createdAt,
                })
                .from(orders)
                .innerJoin(
                    customers,
                    and(
                        eq(customers.id, orders.customerId),
                        eq(customers.vendorId, vendorId),
                    ),
                )
                .where(eq(orders.vendorId, vendorId))
                .orderBy(desc(orders.createdAt))
                .limit(5)
            : Promise.resolve([]),

        canViewFinancials
            ? db
                .select({
                    id: orders.id,
                    orderCode: orders.orderCode,
                    customerName: customers.name,
                    totalKobo: orders.totalKobo,
                    paymentStatus: orders.paymentStatus,
                    fulfillmentStatus: orders.fulfillmentStatus,
                    createdAt: orders.createdAt,
                    itemsPreview: sql<string>`(
                        SELECT COALESCE(
                            string_agg(oi.quantity::text || 'x ' || oi.item_name_snapshot, ', '),
                            ''
                        )
                        FROM order_items oi
                        WHERE oi.vendor_id = ${orders.vendorId}
                          AND oi.order_id = ${orders.id}
                    )`,
                })
                .from(orders)
                .innerJoin(
                    customers,
                    and(
                        eq(customers.id, orders.customerId),
                        eq(customers.vendorId, vendorId),
                    ),
                )
                .where(eq(orders.vendorId, vendorId))
                .orderBy(desc(orders.createdAt))
                .limit(5)
            : Promise.resolve([]),

    ]);

    const ledgerBalanceByAccount = new Map(
        accountLedgerBalances.map((row) => [
            row.accountId,
            safeIntegerFromDatabase(row.balanceDeltaKobo),
        ]),
    );
    const accountBalances = accounts.map((account) => {
        const balanceKobo =
            account.openingBalanceKobo +
            (ledgerBalanceByAccount.get(account.id) ?? 0);
        if (!Number.isSafeInteger(balanceKobo)) {
            throw new Error("An account balance exceeds the supported safe integer range.");
        }
        return { ...account, balanceKobo };
    });
    const monthTotals = monthlyMoney[0];
    const totalBalanceKobo = accountBalances.reduce(
        (sum, account) => sum + account.balanceKobo,
        0,
    );
    if (!Number.isSafeInteger(totalBalanceKobo)) {
        throw new Error("The total account balance exceeds the supported safe integer range.");
    }

    return {
        canViewFinancials,
        accounts: accountBalances,
        totalBalanceKobo,
        monthlyMoneyInKobo: monthTotals
            ? safeIntegerFromDatabase(monthTotals.moneyInKobo)
            : 0,
        monthlyMoneyOutKobo: monthTotals
            ? safeIntegerFromDatabase(monthTotals.moneyOutKobo)
            : 0,
        customersOweKobo: receivablesResult[0]
            ? safeIntegerFromDatabase(receivablesResult[0].total)
            : 0,
        youOweKobo: payablesResult[0]
            ? safeIntegerFromDatabase(payablesResult[0].total)
            : 0,
        salesChannelsCount: channelsCountResult[0]?.total ?? 0,
        spendCategoriesCount: categoriesCountResult[0]?.total ?? 0,
        productsCount: productsCountResult[0]?.total ?? 0,
        ordersCount: ordersCountResult[0]?.total ?? 0,
        recentOrders,
    };
}

export async function getPublicStorefront(slug: string) {
    const [vendor] = await db
        .select({
            id: vendors.id,
            businessName: vendors.businessName,
            tagline: vendors.tagline,
            slug: vendors.slug,
            whatsappNumber: vendors.whatsappNumber,
            instagramHandle: vendors.instagramHandle,
            isStorefrontActive: vendors.isStorefrontActive,
        })
        .from(vendors)
        .where(eq(vendors.slug, slug))
        .limit(1);

    if (!vendor || !vendor.isStorefrontActive) return null;

    const catalog = await listProducts(
        { vendorId: vendor.id, role: "STAFF" },
        { status: "ACTIVE" },
    );

    return {
        businessName: vendor.businessName,
        tagline: vendor.tagline,
        whatsappNumber: vendor.whatsappNumber,
        instagramHandle: vendor.instagramHandle,
        products: catalog
            .filter((product) => product.status === "ACTIVE")
            .map((product) => ({
                id: product.id,
                name: product.name,
                description: product.description,
                imageUrl: product.imageUrl,
                unit: product.unit,
                minSellingPriceKobo: product.minSellingPriceKobo,
                maxSellingPriceKobo: product.maxSellingPriceKobo,
                isSimpleProduct: product.isSimpleProduct,
                variants: product.variants
                    .filter((variant) => variant.isActive)
                    .map((variant) => ({
                        label: variant.label,
                        isDefault: variant.isDefault,
                        sellingPriceKobo: variant.sellingPriceKobo,
                        isSoldOut:
                            variant.trackStock && variant.availableQuantity <= 0,
                    })),
            })),
    };
}