import { and, asc, count, eq } from "drizzle-orm";
import { db } from "@/db";
import {
    financialAccounts,
    ledgerEntries,
    orders,
    products,
    salesChannels,
    spendCategories,
} from "@/db/schema";

export async function getWorkspaceOverview(vendorId: string) {
    const [
        accounts,
        channelsCountResult,
        categoriesCountResult,
        productsCountResult,
        ordersCountResult,
        ledgerCountResult,
    ] = await Promise.all([
        db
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
            .orderBy(asc(financialAccounts.createdAt)),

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
            .where(eq(products.vendorId, vendorId)),

        db
            .select({ total: count() })
            .from(orders)
            .where(eq(orders.vendorId, vendorId)),

        db
            .select({ total: count() })
            .from(ledgerEntries)
            .where(eq(ledgerEntries.vendorId, vendorId)),
    ]);

    const totalOpeningBalanceKobo = accounts.reduce(
        (sum, acc) => sum + acc.openingBalanceKobo,
        0,
    );

    return {
        accounts,
        totalOpeningBalanceKobo,
        salesChannelsCount: channelsCountResult[0]?.total ?? 0,
        spendCategoriesCount: categoriesCountResult[0]?.total ?? 0,
        productsCount: productsCountResult[0]?.total ?? 0,
        ordersCount: ordersCountResult[0]?.total ?? 0,
        ledgerEntriesCount: ledgerCountResult[0]?.total ?? 0,
    };
}