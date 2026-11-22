import { canViewCostPrices } from "@/modules/products/constants";
import {
    getInventorySummary,
    listCatalogSelectors,
    listInventoryMovements,
    listTrackedVariants,
} from "@/modules/products/queries";
import { InventoryWorkspace } from "@/modules/products/components/inventory-workspace";
import { requireVendorPage } from "@/shared/auth/session";

export const instant = false;

export default async function InventoryPage() {
    const { vendor, role } = await requireVendorPage();
    const ctx = { vendorId: vendor.id, role };
    const canViewCosts = canViewCostPrices(role);

    const [trackedVariants, movementPage, summary, selectors] =
        await Promise.all([
            listTrackedVariants(ctx, { tab: "ALL" }),
            listInventoryMovements(ctx, { limit: 100 }),
            getInventorySummary(ctx),
            listCatalogSelectors(ctx),
        ]);

    return (
        <InventoryWorkspace
            key={movementPage.items[0]?.id ?? "empty"}
            businessName={vendor.businessName}
            canViewCosts={canViewCosts}
            trackedVariants={trackedVariants}
            movements={movementPage.items}
            hasMoreMovements={movementPage.hasMore}
            nextMovementOffset={movementPage.nextOffset}
            summary={summary}
            categories={selectors.categories}
            suppliers={selectors.suppliers}
            accounts={selectors.accounts}
        />
    );
}
