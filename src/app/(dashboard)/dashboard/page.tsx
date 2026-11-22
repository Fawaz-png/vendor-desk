import { requireVendorPage } from "@/shared/auth/session";
import { getWorkspaceOverview } from "@/modules/workspace/queries";
import { DashboardOverview } from "@/modules/workspace/components/dashboard-overview";
import {
    canViewCostPrices,
} from "@/modules/products/constants";
import { getInventorySummary } from "@/modules/products/queries";

export const instant = false;

export const metadata = {
    title: "Dashboard",
};

export default async function DashboardPage() {
    const { user, vendor, role } = await requireVendorPage();
    const [overview, inventorySummary] = await Promise.all([
        getWorkspaceOverview(vendor.id),
        getInventorySummary({ vendorId: vendor.id, role }),
    ]);

    const firstName = user.name.trim().split(/\s+/)[0] || "there";
    const baseUrl =
        process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
        "http://localhost:3000";
    const storefrontUrl = `${baseUrl}/${vendor.slug}`;

    const monthLabel = new Intl.DateTimeFormat("en-NG", {
        month: "long",
        year: "numeric",
        timeZone: "Africa/Lagos",
    }).format(new Date());

    return (
        <DashboardOverview
            firstName={firstName}
            businessName={vendor.businessName}
            storefrontUrl={storefrontUrl}
            orderPrefix={vendor.orderPrefix}
            nextOrderSeq={vendor.nextOrderSeq}
            accounts={overview.accounts.filter(
                (account): account is Extract<
                    (typeof overview.accounts)[number],
                    { type: "BANK" | "MOBILE_MONEY" | "CASH" }
                > => account.type !== "OTHER",
            )}
            totalBalanceKobo={overview.totalOpeningBalanceKobo}
            productsCount={overview.productsCount}
            ordersCount={overview.ordersCount}
            monthLabel={monthLabel}
            inventoryAlerts={{
                lowStockCount: inventorySummary.lowStockVariantsCount,
                outOfStockCount: inventorySummary.outOfStockVariantsCount,
                missingCostCount: canViewCostPrices(role)
                    ? (inventorySummary.missingCostVariantsCount ?? 0)
                    : 0,
            }}
        />
    );
}