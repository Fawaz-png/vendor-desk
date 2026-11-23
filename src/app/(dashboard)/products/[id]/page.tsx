import { notFound } from "next/navigation";
import { requireVendorPage } from "@/shared/auth/session";
import { canViewCostPrices } from "@/modules/products/constants";
import {
    getProductDetail,
    listCatalogSelectors,
    listTrackedVariants,
} from "@/modules/products/queries";
import { ProductDetailWorkspace } from "@/modules/products/components/product-detail-workspace";

export const instant = false;

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ProductDetailPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const [{ vendor, role }, { id }] = await Promise.all([
        requireVendorPage(),
        params,
    ]);

    if (!UUID_REGEX.test(id)) notFound();

    const allowCost = canViewCostPrices(role);
    const ctx = { vendorId: vendor.id, role };

    const [product, selectors, trackedVariants] = await Promise.all([
        getProductDetail(ctx, id),
        listCatalogSelectors(ctx),
        allowCost
            ? listTrackedVariants(ctx, { tab: "ALL" })
            : Promise.resolve([]),
    ]);

    if (!product) notFound();

    const restockableVariants = trackedVariants.map((variant) => ({
        variantId: variant.variantId,
        productId: variant.productId,
        productName: variant.productName,
        variantLabel: variant.variantLabel,
        isDefault: variant.isDefault,
        unit: variant.productUnit,
        stockQuantity: variant.stockQuantity,
        costPriceKobo: variant.costPriceKobo,
    }));

    return (
        <ProductDetailWorkspace
            product={product}
            canDeleteProducts={role === "OWNER"}
            categories={selectors.categories}
            suppliers={selectors.suppliers}
            accounts={selectors.accounts}
            restockableVariants={restockableVariants}
        />
    );
}
