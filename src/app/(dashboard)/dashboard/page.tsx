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
        getWorkspaceOverview(vendor.id, role),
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
    type WorkspaceAccount = (typeof overview.accounts)[number];
    const accounts = overview.accounts
        .filter(
            (
                account,
            ): account is WorkspaceAccount & {
                type: Exclude<WorkspaceAccount["type"], "OTHER">;
            } => account.type !== "OTHER",
        )
        .map((account) => ({
            ...account,
            accountNumber: account.accountNumber
                ? `•••• ${account.accountNumber.slice(-4)}`
                : null,
        }));

    return (
        <DashboardOverview
            workspaceId={vendor.id}
            firstName={firstName}
            businessName={vendor.businessName}
            storefrontUrl={storefrontUrl}
            accounts={accounts}
            canViewFinancials={overview.canViewFinancials}
            canCreateOrders={role === "OWNER" || role === "STAFF"}
            totalBalanceKobo={overview.totalBalanceKobo}
            monthlyMoneyInKobo={overview.monthlyMoneyInKobo}
            monthlyMoneyOutKobo={overview.monthlyMoneyOutKobo}
            customersOweKobo={overview.customersOweKobo}
            youOweKobo={overview.youOweKobo}
            productsCount={overview.productsCount}
            ordersCount={overview.ordersCount}
            recentOrders={overview.recentOrders}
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