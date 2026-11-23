import { requireVendorPage } from "@/shared/auth/session";
import {
    canViewCostPrices,
    type ProductStatus,
    type ProductType,
} from "@/modules/products/constants";
import {
    getCatalogInsights,
    getInventorySummary,
    listCatalogSelectors,
    listProductsPage,
    listTrackedVariants,
    PRODUCT_PAGE_SIZE,
    type ListProductsFilters,
    type ProductSortOption,
} from "@/modules/products/queries";
import { ProductsWorkspace } from "@/modules/products/components/products-workspace";

export const instant = false;

type RawSearchParams = Record<string, string | string[] | undefined>;

function firstParam(value: string | string[] | undefined): string | undefined {
    if (Array.isArray(value)) return value[0];
    return value;
}

const VALID_STATUSES = new Set([
    "ALL_ACTIVE_AND_DRAFT",
    "ACTIVE",
    "DRAFT",
    "ARCHIVED",
    "ALL",
]);
const VALID_TYPES = new Set(["ALL", "PRODUCT", "SERVICE", "DIGITAL"]);
const VALID_STOCK_FILTERS = new Set([
    "ALL",
    "IN_STOCK",
    "LOW_STOCK",
    "OUT_OF_STOCK",
    "LOW_OR_OUT",
    "UNTRACKED",
]);
const VALID_MARGIN_FILTERS = new Set([
    "ALL",
    "MISSING_COST",
    "NEGATIVE",
    "UNDER_20",
]);
const VALID_SORTS = new Set<ProductSortOption>([
    "updated_desc",
    "newest",
    "name_asc",
    "price_asc",
    "price_desc",
    "stock_asc",
    "margin_asc",
    "value_desc",
]);

export default async function ProductsPage({
    searchParams,
}: {
    searchParams: Promise<RawSearchParams>;
}) {
    const [{ vendor, role }, resolvedParams] = await Promise.all([
        requireVendorPage(),
        searchParams,
    ]);

    const allowCost = canViewCostPrices(role);
    const ctx = { vendorId: vendor.id, role };

    const rawStatus = firstParam(resolvedParams.status);
    const rawType = firstParam(resolvedParams.type);
    const rawStock = firstParam(resolvedParams.stock);
    const rawMargin = firstParam(resolvedParams.margin);
    const rawSort = firstParam(resolvedParams.sort);
    const rawCategory = firstParam(resolvedParams.category);
    const rawSearch = firstParam(resolvedParams.q)?.trim() ?? "";
    const rawPage = Number(firstParam(resolvedParams.page) ?? "1");
    const currentPage =
        Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;

    const filters: ListProductsFilters = {
        search: rawSearch || undefined,
        categoryId: rawCategory || undefined,
        status:
            rawStatus && VALID_STATUSES.has(rawStatus)
                ? (rawStatus as ProductStatus | "ALL_ACTIVE_AND_DRAFT" | "ALL")
                : "ALL_ACTIVE_AND_DRAFT",
        type:
            rawType && VALID_TYPES.has(rawType)
                ? (rawType as ProductType | "ALL")
                : "ALL",
        stockFilter:
            rawStock && VALID_STOCK_FILTERS.has(rawStock)
                ? (rawStock as NonNullable<ListProductsFilters["stockFilter"]>)
                : "ALL",
        marginFilter:
            allowCost && rawMargin && VALID_MARGIN_FILTERS.has(rawMargin)
                ? (rawMargin as NonNullable<ListProductsFilters["marginFilter"]>)
                : "ALL",
        sortBy:
            rawSort && VALID_SORTS.has(rawSort as ProductSortOption)
                ? (rawSort as ProductSortOption)
                : "updated_desc",
    };

    const [productPage, summary, catalogInsights, selectors, trackedVariants] =
        await Promise.all([
            listProductsPage(ctx, filters, currentPage),
            getInventorySummary(ctx),
            getCatalogInsights(ctx),
            listCatalogSelectors(ctx),
            allowCost
                ? listTrackedVariants(ctx, { tab: "ALL" })
                : Promise.resolve([]),
        ]);

    const restockableVariants = trackedVariants.map((v) => ({
        variantId: v.variantId,
        productId: v.productId,
        productName: v.productName,
        variantLabel: v.variantLabel,
        isDefault: v.isDefault,
        unit: v.productUnit,
        stockQuantity: v.stockQuantity,
        costPriceKobo: v.costPriceKobo,
    }));

    return (
        <ProductsWorkspace
            key={JSON.stringify({
                page: productPage.page,
                search: rawSearch,
                category: filters.categoryId,
                status: filters.status,
                type: filters.type,
                stock: filters.stockFilter,
                margin: filters.marginFilter,
                sort: filters.sortBy,
            })}
            businessName={vendor.businessName}
            canViewCosts={allowCost}
            products={productPage.items}
            totalProducts={productPage.total}
            currentPage={productPage.page}
            pageSize={PRODUCT_PAGE_SIZE}
            catalogInsights={catalogInsights}
            summary={summary}
            categories={selectors.categories}
            suppliers={selectors.suppliers}
            accounts={selectors.accounts}
            restockableVariants={restockableVariants}
            initialFilters={{
                q: rawSearch,
                category: rawCategory ?? "",
                status: filters.status ?? "ALL_ACTIVE_AND_DRAFT",
                type: filters.type ?? "ALL",
                stock: filters.stockFilter ?? "ALL",
                margin: filters.marginFilter ?? "ALL",
                sort: filters.sortBy ?? "updated_desc",
            }}
        />
    );
}