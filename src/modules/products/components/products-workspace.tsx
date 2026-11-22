"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
    AlertTriangle,
    ArrowUpRight,
    Check,
    Copy,
    CopyPlus,
    Download,
    Eye,
    EyeOff,
    FileSpreadsheet,
    FileText,
    LayoutGrid,
    List,
    MoreHorizontal,
    Package,
    Pencil,
    Plus,
    Printer,
    Search,
    SlidersHorizontal,
    TrendingDown,
    Truck,
    X,
} from "lucide-react";
import { toast } from "sonner";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import {
    formatNairaCompact,
    formatPriceRange,
    getActionErrorMessage,
} from "@/shared/lib/formatters";
import { duplicateProductAction, updateVariantAction } from "../actions";
import { PRODUCT_STATUS_META } from "../constants";
import { exportProductsCatalog } from "../lib/export";
import type { getInventorySummary, ProductSortOption } from "../queries";
import {
    AdjustStockSheet,
    type AdjustableVariantTarget,
} from "./adjust-stock-sheet";
import { BulkActionsBar } from "./bulk-actions-bar";
import { NairaInput } from "./naira-input";
import {
    ProductFormSheet,
    type CategoryOption,
    type EditableProductTarget,
} from "./product-form-sheet";
import {
    ProductsPrintSheet,
    type ProductCatalogRow,
} from "./products-print-sheet";
import {
    RestockSheet,
    type RestockAccountOption,
    type RestockSupplierOption,
    type RestockableVariantOption,
} from "./restock-sheet";
import { StockHealthBar } from "./stock-health-bar";
import { WhatsAppCopyButton } from "./whatsapp-copy-button";

type InventorySummary = Awaited<ReturnType<typeof getInventorySummary>>;

type ActiveFilters = {
    q: string;
    category: string;
    status: string;
    type: string;
    stock: string;
    margin: string;
    sort: ProductSortOption;
};

type ProductsWorkspaceProps = {
    businessName: string;
    canViewCosts: boolean;
    products: ProductCatalogRow[];
    summary: InventorySummary;
    categories: CategoryOption[];
    suppliers: RestockSupplierOption[];
    accounts: RestockAccountOption[];
    restockableVariants: RestockableVariantOption[];
    initialFilters: ActiveFilters;
};

function buildFilteredWhatsAppPriceList(
    businessName: string,
    items: ProductCatalogRow[],
): string {
    const lines: string[] = [`*${businessName} — Price List*`, ""];
    for (const product of items) {
        const active = product.variants.filter((v) => v.isActive);
        const pool = active.length > 0 ? active : product.variants;
        if (product.isSimpleProduct && pool[0]) {
            const v = pool[0];
            const status = !v.trackStock
                ? ""
                : v.availableQuantity > 0
                    ? ""
                    : " (Sold out)";
            lines.push(
                `• ${product.name} — ${formatNairaCompact(v.sellingPriceKobo)}${status}`,
            );
        } else if (pool.length > 0) {
            lines.push(
                `• *${product.name}* (${formatPriceRange(product.minSellingPriceKobo, product.maxSellingPriceKobo)})`,
            );
            for (const v of pool) {
                const status = !v.trackStock
                    ? ""
                    : v.availableQuantity > 0
                        ? ""
                        : " (Sold out)";
                lines.push(
                    `   - ${v.label}: ${formatNairaCompact(v.sellingPriceKobo)}${status}`,
                );
            }
        }
    }
    return lines.join("\n");
}

export function ProductsWorkspace({
    businessName,
    canViewCosts,
    products,
    summary,
    categories,
    suppliers,
    accounts,
    restockableVariants,
    initialFilters,
}: ProductsWorkspaceProps) {
    const router = useRouter();
    const pathname = usePathname();

    // Instant client-side filter state (synced quietly to URL without server reload)
    const [filters, setFilters] = useState<ActiveFilters>(initialFilters);
    const [hideValues, setHideValues] = useState(false);
    const [viewMode, setViewMode] = useState<"table" | "grid">("table");
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    // Action sheets
    const [productSheetOpen, setProductSheetOpen] = useState(false);
    const [editingProduct, setEditingProduct] =
        useState<EditableProductTarget | null>(null);
    const [restockSheetOpen, setRestockSheetOpen] = useState(false);
    const [restockTarget, setRestockTarget] =
        useState<RestockableVariantOption | null>(null);
    const [adjustTarget, setAdjustTarget] =
        useState<AdjustableVariantTarget | null>(null);

    // Inline quick-price edit for simple products
    const [inlinePriceVariantId, setInlinePriceVariantId] = useState<
        string | null
    >(null);
    const [inlinePriceKobo, setInlinePriceKobo] = useState<number | null>(null);

    const [isMutating, startMutation] = useTransition();

    function updateFilters(patch: Partial<ActiveFilters>) {
        const next: ActiveFilters = { ...filters, ...patch };
        setFilters(next);

        const params = new URLSearchParams();
        if (next.q.trim()) params.set("q", next.q.trim());
        if (next.category) params.set("category", next.category);
        if (next.status && next.status !== "ALL_ACTIVE_AND_DRAFT") {
            params.set("status", next.status);
        }
        if (next.type && next.type !== "ALL") params.set("type", next.type);
        if (next.stock && next.stock !== "ALL") params.set("stock", next.stock);
        if (canViewCosts && next.margin && next.margin !== "ALL") {
            params.set("margin", next.margin);
        }
        if (next.sort && next.sort !== "updated_desc") {
            params.set("sort", next.sort);
        }
        const qs = params.toString();
        window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    }

    function clearAllFilters() {
        updateFilters({
            q: "",
            category: "",
            status: "ALL_ACTIVE_AND_DRAFT",
            type: "ALL",
            stock: "ALL",
            margin: "ALL",
            sort: "updated_desc",
        });
    }

    // Live Shelf & Margin Analytics (computed across non-archived catalog)
    const catalogInsights = useMemo(() => {
        let totalUnitsOnShelf = 0;
        let totalRetailValueKobo = 0;
        let costedRetailValueKobo = 0;
        let costedCostValueKobo = 0;
        let lowMarginProductsCount = 0;
        let draftProductsCount = 0;

        for (const p of products) {
            if (p.status === "ARCHIVED") continue;
            if (p.status === "DRAFT") draftProductsCount += 1;

            if (
                canViewCosts &&
                p.lowestMarginPercent !== null &&
                p.lowestMarginPercent < 20
            ) {
                lowMarginProductsCount += 1;
            }

            for (const v of p.variants) {
                if (!v.isActive || !v.trackStock) continue;
                const qty = Math.max(0, v.stockQuantity);
                totalUnitsOnShelf += qty;
                totalRetailValueKobo += qty * v.sellingPriceKobo;

                if (canViewCosts && v.costPriceKobo !== null) {
                    costedRetailValueKobo += qty * v.sellingPriceKobo;
                    costedCostValueKobo += qty * v.costPriceKobo;
                }
            }
        }

        const projectedProfitKobo = costedRetailValueKobo - costedCostValueKobo;

        return {
            totalUnitsOnShelf,
            totalRetailValueKobo,
            projectedProfitKobo,
            lowMarginProductsCount,
            draftProductsCount,
        };
    }, [products, canViewCosts]);

    // 0ms client-side filtering & sorting
    const filteredProducts = useMemo(() => {
        const needle = filters.q.trim().toLowerCase();

        const matched = products.filter((p) => {
            // Status filter
            if (filters.status === "ALL_ACTIVE_AND_DRAFT") {
                if (p.status === "ARCHIVED") return false;
            } else if (filters.status !== "ALL" && p.status !== filters.status) {
                return false;
            }

            if (filters.category && p.categoryId !== filters.category) {
                return false;
            }

            if (filters.type !== "ALL" && p.type !== filters.type) {
                return false;
            }

            if (needle) {
                const inName = p.name.toLowerCase().includes(needle);
                const inDesc = (p.description ?? "").toLowerCase().includes(needle);
                const inVariant = p.variants.some(
                    (v) =>
                        v.label.toLowerCase().includes(needle) ||
                        (v.sku ?? "").toLowerCase().includes(needle),
                );
                if (!inName && !inDesc && !inVariant) return false;
            }

            // Stock filter
            if (filters.stock === "IN_STOCK") {
                if (!p.tracksAnyStock || p.hasOutOfStock || p.hasLowStock) return false;
            } else if (filters.stock === "LOW_STOCK") {
                if (!p.hasLowStock) return false;
            } else if (filters.stock === "OUT_OF_STOCK") {
                if (!p.hasOutOfStock) return false;
            } else if (filters.stock === "LOW_OR_OUT") {
                if (!p.hasLowStock && !p.hasOutOfStock) return false;
            } else if (filters.stock === "UNTRACKED") {
                if (p.tracksAnyStock) return false;
            }

            // Margin filter (privileged only)
            if (canViewCosts && filters.margin !== "ALL") {
                if (filters.margin === "MISSING_COST" && !p.hasMissingCost) {
                    return false;
                }
                if (
                    filters.margin === "NEGATIVE" &&
                    !(p.lowestMarginPercent !== null && p.lowestMarginPercent < 0)
                ) {
                    return false;
                }
                if (
                    filters.margin === "UNDER_20" &&
                    !(p.lowestMarginPercent !== null && p.lowestMarginPercent < 20)
                ) {
                    return false;
                }
            }

            return true;
        });

        const sorted = [...matched];
        const sort = filters.sort;

        if (sort === "newest") {
            sorted.sort(
                (a, b) =>
                    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
            );
        } else if (sort === "name_asc") {
            sorted.sort((a, b) => a.name.localeCompare(b.name));
        } else if (sort === "price_asc") {
            sorted.sort((a, b) => a.minSellingPriceKobo - b.minSellingPriceKobo);
        } else if (sort === "price_desc") {
            sorted.sort((a, b) => b.maxSellingPriceKobo - a.maxSellingPriceKobo);
        } else if (sort === "stock_asc") {
            sorted.sort((a, b) => {
                if (a.tracksAnyStock !== b.tracksAnyStock) {
                    return a.tracksAnyStock ? -1 : 1;
                }
                return a.totalAvailableQuantity - b.totalAvailableQuantity;
            });
        } else if (canViewCosts && sort === "margin_asc") {
            sorted.sort((a, b) => {
                if (a.lowestMarginPercent === null && b.lowestMarginPercent === null) {
                    return 0;
                }
                if (a.lowestMarginPercent === null) return 1;
                if (b.lowestMarginPercent === null) return -1;
                return a.lowestMarginPercent - b.lowestMarginPercent;
            });
        } else if (canViewCosts && sort === "value_desc") {
            sorted.sort(
                (a, b) => (b.totalStockValueKobo ?? 0) - (a.totalStockValueKobo ?? 0),
            );
        } else {
            sorted.sort(
                (a, b) =>
                    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
            );
        }

        return sorted;
    }, [products, filters, canViewCosts]);

    const activeTab =
        filters.status === "ARCHIVED"
            ? "ARCHIVED"
            : filters.status === "DRAFT"
                ? "DRAFT"
                : filters.margin === "MISSING_COST"
                    ? "MISSING_COST"
                    : filters.margin === "UNDER_20"
                        ? "UNDER_20"
                        : filters.stock === "LOW_OR_OUT" ||
                            filters.stock === "LOW_STOCK" ||
                            filters.stock === "OUT_OF_STOCK"
                            ? "LOW_OR_OUT"
                            : "ALL";

    const hasActiveFilters =
        Boolean(filters.q.trim()) ||
        Boolean(filters.category) ||
        filters.status !== "ALL_ACTIVE_AND_DRAFT" ||
        filters.type !== "ALL" ||
        filters.stock !== "ALL" ||
        filters.margin !== "ALL";

    // Selection helpers (privileged only)
    const visibleIds = filteredProducts.map((p) => p.id);
    const activeSelectedIds = selectedIds.filter((id) => visibleIds.includes(id));
    const allVisibleSelected =
        visibleIds.length > 0 && activeSelectedIds.length === visibleIds.length;

    function toggleSelectAll() {
        setSelectedIds(allVisibleSelected ? [] : visibleIds);
    }

    function toggleSelectOne(id: string) {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
    }

    function renderSecretMoney(kobo: number) {
        return hideValues ? "₦••••••" : formatNairaCompact(kobo);
    }

    // Actions
    function openAddProduct() {
        setEditingProduct(null);
        setProductSheetOpen(true);
    }

    function openEditProduct(product: ProductCatalogRow) {
        setEditingProduct({
            id: product.id,
            name: product.name,
            description: product.description,
            categoryId: product.categoryId,
            type: product.type,
            status: product.status,
            unit: product.unit,
            imageUrl: product.imageUrl,
        });
        setProductSheetOpen(true);
    }

    function openRestockForProduct(product: ProductCatalogRow) {
        const primaryTracked =
            product.variants.find((v) => v.isActive && v.trackStock) ??
            product.variants.find((v) => v.trackStock);

        if (!primaryTracked) {
            toast.error("Enable stock tracking on this product first.");
            return;
        }

        setRestockTarget({
            variantId: primaryTracked.id,
            productId: product.id,
            productName: product.name,
            variantLabel: primaryTracked.label,
            isDefault: primaryTracked.isDefault,
            unit: product.unit,
            stockQuantity: primaryTracked.stockQuantity,
            costPriceKobo: primaryTracked.costPriceKobo,
        });
        setRestockSheetOpen(true);
    }

    function openAdjustForProduct(product: ProductCatalogRow) {
        const primaryTracked =
            product.variants.find((v) => v.isActive && v.trackStock) ??
            product.variants.find((v) => v.trackStock);

        if (!primaryTracked) {
            toast.error("Stock tracking is turned off for this item.");
            return;
        }

        setAdjustTarget({
            variantId: primaryTracked.id,
            productName: product.name,
            variantLabel: primaryTracked.label,
            isDefault: primaryTracked.isDefault,
            unit: product.unit,
            stockQuantity: primaryTracked.stockQuantity,
            reservedQuantity: primaryTracked.reservedQuantity,
        });
    }

    function handleDuplicate(product: ProductCatalogRow) {
        startMutation(async () => {
            const res = await duplicateProductAction({ productId: product.id });
            if (!res.ok) {
                toast.error(getActionErrorMessage(res));
                return;
            }
            toast.success(`Duplicated "${product.name}" as a draft`);
            router.refresh();
        });
    }

    function startInlinePriceEdit(product: ProductCatalogRow) {
        const defaultVariant = product.variants[0];
        if (!product.isSimpleProduct || !defaultVariant) return;
        setInlinePriceVariantId(defaultVariant.id);
        setInlinePriceKobo(defaultVariant.sellingPriceKobo);
    }

    function saveInlinePrice(product: ProductCatalogRow) {
        const variant = product.variants[0];
        if (
            !variant ||
            inlinePriceKobo === null ||
            inlinePriceKobo < 0 ||
            inlinePriceKobo === variant.sellingPriceKobo
        ) {
            setInlinePriceVariantId(null);
            return;
        }

        startMutation(async () => {
            const res = await updateVariantAction({
                variantId: variant.id,
                label: variant.label,
                sku: variant.sku,
                sellingPriceKobo: inlinePriceKobo,
                compareAtPriceKobo: variant.compareAtPriceKobo,
                trackStock: variant.trackStock,
                allowBackorder: variant.allowBackorder,
                lowStockThreshold: variant.lowStockThreshold,
                isActive: variant.isActive,
                priceTiers: variant.priceTiers.map((t) => ({
                    minQty: t.minQty,
                    unitPriceKobo: t.unitPriceKobo,
                    label: t.label,
                })),
            });

            if (!res.ok) {
                toast.error(getActionErrorMessage(res));
                return;
            }

            toast.success("Selling price updated");
            setInlinePriceVariantId(null);
            router.refresh();
        });
    }

    async function handleExport(format: "xlsx" | "csv") {
        try {
            await exportProductsCatalog(filteredProducts, {
                format,
                canViewCosts,
                businessName,
            });
            toast.success(
                format === "xlsx"
                    ? "Excel workbook downloaded"
                    : "CSV file downloaded",
            );
        } catch {
            toast.error("Could not generate export file.");
        }
    }

    async function handleCopyFilteredWhatsApp() {
        if (filteredProducts.length === 0) {
            toast.error("No products in the current list to copy.");
            return;
        }
        try {
            const text = buildFilteredWhatsAppPriceList(
                businessName,
                filteredProducts,
            );
            await navigator.clipboard.writeText(text);
            toast.success(
                `Copied ${filteredProducts.length} item${filteredProducts.length === 1 ? "" : "s"} for WhatsApp`,
            );
        } catch {
            toast.error("Could not copy to clipboard.");
        }
    }

    return (
        <>
            <div className="no-print space-y-6 pb-20">
                {/* Compact Header (Aligned with DashboardOverview) */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                            Products
                        </h1>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Pricing, shelf stock, margins, and WhatsApp price lists
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <DropdownMenu>
                            <DropdownMenuTrigger className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus:outline-none">
                                <Download className="h-3.5 w-3.5 text-muted-foreground" />
                                Share & Export
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                align="end"
                                className="w-56 rounded-xl border border-border p-1.5"
                            >
                                <DropdownMenuItem
                                    onClick={handleCopyFilteredWhatsApp}
                                    className="cursor-pointer rounded-lg"
                                >
                                    <Copy className="mr-2 h-4 w-4 text-accent-foreground" />
                                    Copy WhatsApp price list
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    onClick={() => handleExport("xlsx")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    <FileSpreadsheet className="mr-2 h-4 w-4 text-success" />
                                    Download Excel (.xlsx)
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => handleExport("csv")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    <FileText className="mr-2 h-4 w-4 text-muted-foreground" />
                                    Download CSV (.csv)
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => window.print()}
                                    className="cursor-pointer rounded-lg"
                                >
                                    <Printer className="mr-2 h-4 w-4 text-muted-foreground" />
                                    Print / Save PDF price list
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>

                        {canViewCosts && (
                            <button
                                type="button"
                                onClick={() => {
                                    setRestockTarget(null);
                                    setRestockSheetOpen(true);
                                }}
                                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted/60"
                            >
                                <Truck className="h-3.5 w-3.5 text-muted-foreground" />
                                Record restock
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={openAddProduct}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Add product
                        </button>
                    </div>
                </div>

                {/* Catalog Metrics Strip: Bold Value Anchor + Operational Counters */}
                {canViewCosts ? (
                    <div className="grid gap-3 lg:grid-cols-12">
                        <div className="flex flex-col justify-between rounded-2xl bg-[#18181B] px-5 py-4 text-[#FAF9F7] shadow-sm lg:col-span-5">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] font-medium text-zinc-400">
                                    Retail shelf value
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setHideValues((v) => !v)}
                                    aria-label={
                                        hideValues
                                            ? "Show stock values"
                                            : "Hide stock values"
                                    }
                                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/10 text-zinc-200 transition-colors hover:bg-white/15"
                                >
                                    {hideValues ? (
                                        <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                        <Eye className="h-3.5 w-3.5" />
                                    )}
                                </button>
                            </div>

                            <p className="money mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                                {renderSecretMoney(
                                    catalogInsights.totalRetailValueKobo,
                                )}
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-2.5 text-xs text-zinc-400">
                                <span>
                                    Cost{" "}
                                    <strong className="money font-medium text-zinc-100">
                                        {renderSecretMoney(
                                            summary.totalInventoryValueKobo ?? 0,
                                        )}
                                    </strong>
                                </span>
                                <span>
                                    Est. profit{" "}
                                    <strong className="money font-medium text-emerald-400">
                                        {renderSecretMoney(
                                            catalogInsights.projectedProfitKobo,
                                        )}
                                    </strong>
                                </span>
                            </div>
                        </div>

                        <div className="editorial-card grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card sm:grid-cols-4 sm:divide-y-0 lg:col-span-7">
                            <button
                                type="button"
                                onClick={() =>
                                    updateFilters({
                                        status: "ALL_ACTIVE_AND_DRAFT",
                                        stock: "ALL",
                                        margin: "ALL",
                                    })
                                }
                                className="flex cursor-pointer flex-col justify-between px-4 py-4 text-left transition-colors hover:bg-muted/40"
                            >
                                <p className="text-[11px] font-medium text-muted-foreground">
                                    Active items
                                </p>
                                <div className="mt-2">
                                    <p className="money text-2xl font-semibold text-foreground">
                                        {summary.activeProductsCount}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        {catalogInsights.totalUnitsOnShelf.toLocaleString(
                                            "en-NG",
                                        )}{" "}
                                        units stocked
                                    </p>
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    updateFilters({
                                        status: "ALL_ACTIVE_AND_DRAFT",
                                        stock:
                                            filters.stock === "LOW_STOCK"
                                                ? "ALL"
                                                : "LOW_STOCK",
                                        margin: "ALL",
                                    })
                                }
                                className={`flex cursor-pointer flex-col justify-between px-4 py-4 text-left transition-colors hover:bg-muted/40 ${
                                    filters.stock === "LOW_STOCK"
                                        ? "bg-amber-50/70"
                                        : ""
                                }`}
                            >
                                <p className="text-[11px] font-medium text-muted-foreground">
                                    Running low
                                </p>
                                <div className="mt-2">
                                    <p className="money text-2xl font-semibold text-warning">
                                        {summary.lowStockVariantsCount}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        Tap to filter
                                    </p>
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    updateFilters({
                                        status: "ALL_ACTIVE_AND_DRAFT",
                                        stock:
                                            filters.stock === "OUT_OF_STOCK"
                                                ? "ALL"
                                                : "OUT_OF_STOCK",
                                        margin: "ALL",
                                    })
                                }
                                className={`flex cursor-pointer flex-col justify-between px-4 py-4 text-left transition-colors hover:bg-muted/40 ${
                                    filters.stock === "OUT_OF_STOCK"
                                        ? "bg-rose-50/70"
                                        : ""
                                }`}
                            >
                                <p className="text-[11px] font-medium text-muted-foreground">
                                    Out of stock
                                </p>
                                <div className="mt-2">
                                    <p className="money text-2xl font-semibold text-destructive">
                                        {summary.outOfStockVariantsCount}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        Needs restock
                                    </p>
                                </div>
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    updateFilters({
                                        status: "ALL_ACTIVE_AND_DRAFT",
                                        stock: "ALL",
                                        margin:
                                            filters.margin === "MISSING_COST"
                                                ? "ALL"
                                                : "MISSING_COST",
                                    })
                                }
                                className={`flex cursor-pointer flex-col justify-between px-4 py-4 text-left transition-colors hover:bg-muted/40 ${
                                    filters.margin === "MISSING_COST"
                                        ? "bg-accent/60"
                                        : ""
                                }`}
                            >
                                <p className="text-[11px] font-medium text-muted-foreground">
                                    Missing cost
                                </p>
                                <div className="mt-2">
                                    <p className="money text-2xl font-semibold text-foreground">
                                        {summary.missingCostVariantsCount ?? 0}
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                                        For profit math
                                    </p>
                                </div>
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="editorial-card grid grid-cols-3 divide-x divide-border overflow-hidden rounded-2xl border border-border bg-card">
                        <button
                            type="button"
                            onClick={() =>
                                updateFilters({
                                    status: "ALL_ACTIVE_AND_DRAFT",
                                    stock: "ALL",
                                    margin: "ALL",
                                })
                            }
                            className="cursor-pointer px-4 py-3.5 text-left transition-colors hover:bg-muted/40"
                        >
                            <p className="text-[11px] font-medium text-muted-foreground">
                                Active products
                            </p>
                            <p className="money mt-1 text-xl font-semibold text-foreground">
                                {summary.activeProductsCount}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                {catalogInsights.totalUnitsOnShelf.toLocaleString(
                                    "en-NG",
                                )}{" "}
                                units on shelf
                            </p>
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                updateFilters({
                                    status: "ALL_ACTIVE_AND_DRAFT",
                                    stock:
                                        filters.stock === "LOW_STOCK"
                                            ? "ALL"
                                            : "LOW_STOCK",
                                    margin: "ALL",
                                })
                            }
                            className={`cursor-pointer px-4 py-3.5 text-left transition-colors hover:bg-muted/40 ${
                                filters.stock === "LOW_STOCK"
                                    ? "bg-amber-50/70"
                                    : ""
                            }`}
                        >
                            <p className="text-[11px] font-medium text-muted-foreground">
                                Running low
                            </p>
                            <p className="money mt-1 text-xl font-semibold text-warning">
                                {summary.lowStockVariantsCount}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                Tap to filter
                            </p>
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                updateFilters({
                                    status: "ALL_ACTIVE_AND_DRAFT",
                                    stock:
                                        filters.stock === "OUT_OF_STOCK"
                                            ? "ALL"
                                            : "OUT_OF_STOCK",
                                    margin: "ALL",
                                })
                            }
                            className={`cursor-pointer px-4 py-3.5 text-left transition-colors hover:bg-muted/40 ${
                                filters.stock === "OUT_OF_STOCK"
                                    ? "bg-rose-50/70"
                                    : ""
                            }`}
                        >
                            <p className="text-[11px] font-medium text-muted-foreground">
                                Out of stock
                            </p>
                            <p className="money mt-1 text-xl font-semibold text-destructive">
                                {summary.outOfStockVariantsCount}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                Needs restock
                            </p>
                        </button>
                    </div>
                )}

                {/* Actionable Low-Margin Callout (Privileged Roles Only) */}
                {canViewCosts && catalogInsights.lowMarginProductsCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-amber-50/70 px-4 py-2.5 text-xs">
                        <div className="flex items-center gap-2 text-foreground">
                            <TrendingDown className="h-4 w-4 shrink-0 text-amber-700" />
                            <span>
                                <strong>
                                    {catalogInsights.lowMarginProductsCount}{" "}
                                    {catalogInsights.lowMarginProductsCount === 1
                                        ? "item has"
                                        : "items have"}
                                </strong>{" "}
                                a profit margin under 20% (or selling at a loss).
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() =>
                                updateFilters({
                                    status: "ALL_ACTIVE_AND_DRAFT",
                                    stock: "ALL",
                                    margin:
                                        filters.margin === "UNDER_20"
                                            ? "ALL"
                                            : "UNDER_20",
                                })
                            }
                            className="cursor-pointer font-semibold text-amber-900 underline-offset-2 hover:underline"
                        >
                            {filters.margin === "UNDER_20"
                                ? "Show all items"
                                : "Review low margins"}
                        </button>
                    </div>
                )}

                {/* Filter, Tabs & Sort Bar */}
                <section className="editorial-card space-y-3 rounded-2xl border border-border bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {(
                                [
                                    { id: "ALL", label: "All" },
                                    { id: "LOW_OR_OUT", label: "Low / Out" },
                                    { id: "DRAFT", label: "Drafts" },
                                    ...(canViewCosts
                                        ? [
                                            {
                                                id: "MISSING_COST",
                                                label: "Missing cost",
                                            },
                                        ]
                                        : []),
                                    { id: "ARCHIVED", label: "Archived" },
                                ] as const
                            ).map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => {
                                            if (tab.id === "ALL") {
                                                updateFilters({
                                                    status: "ALL_ACTIVE_AND_DRAFT",
                                                    stock: "ALL",
                                                    margin: "ALL",
                                                });
                                            } else if (tab.id === "LOW_OR_OUT") {
                                                updateFilters({
                                                    status: "ALL_ACTIVE_AND_DRAFT",
                                                    stock: "LOW_OR_OUT",
                                                    margin: "ALL",
                                                });
                                            } else if (tab.id === "DRAFT") {
                                                updateFilters({
                                                    status: "DRAFT",
                                                    stock: "ALL",
                                                    margin: "ALL",
                                                });
                                            } else if (tab.id === "MISSING_COST") {
                                                updateFilters({
                                                    status: "ALL_ACTIVE_AND_DRAFT",
                                                    stock: "ALL",
                                                    margin: "MISSING_COST",
                                                });
                                            } else if (tab.id === "ARCHIVED") {
                                                updateFilters({
                                                    status: "ARCHIVED",
                                                    stock: "ALL",
                                                    margin: "ALL",
                                                });
                                            }
                                        }}
                                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${isActive
                                                ? "bg-foreground text-background"
                                                : "bg-secondary text-muted-foreground hover:text-foreground"
                                            }`}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="flex items-center gap-2">
                            <span className="text-[11px] text-muted-foreground">
                                {filteredProducts.length}{" "}
                                {filteredProducts.length === 1 ? "item" : "items"}
                            </span>
                            <div className="flex items-center rounded-lg border border-border bg-secondary/60 p-0.5">
                                <button
                                    type="button"
                                    onClick={() => setViewMode("table")}
                                    aria-label="Table view"
                                    className={`cursor-pointer rounded-md p-1.5 transition-colors ${viewMode === "table"
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                        }`}
                                >
                                    <List className="h-3.5 w-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewMode("grid")}
                                    aria-label="Photo grid view"
                                    className={`cursor-pointer rounded-md p-1.5 transition-colors ${viewMode === "grid"
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                        }`}
                                >
                                    <LayoutGrid className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                        <div className="relative flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                type="search"
                                value={filters.q}
                                onChange={(e) =>
                                    updateFilters({ q: e.target.value })
                                }
                                placeholder="Search name, shade, size, or SKU..."
                                className="w-full rounded-xl border border-input bg-background py-2 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                            />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={filters.category}
                                onChange={(e) =>
                                    updateFilters({ category: e.target.value })
                                }
                                aria-label="Filter by category"
                                className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium text-foreground"
                            >
                                <option value="">All categories</option>
                                {categories.map((cat) => (
                                    <option key={cat.id} value={cat.id}>
                                        {cat.name}
                                    </option>
                                ))}
                            </select>

                            <select
                                value={filters.type}
                                onChange={(e) =>
                                    updateFilters({ type: e.target.value })
                                }
                                aria-label="Filter by type"
                                className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium text-foreground"
                            >
                                <option value="ALL">All types</option>
                                <option value="PRODUCT">Physical</option>
                                <option value="SERVICE">Service</option>
                                <option value="DIGITAL">Digital</option>
                            </select>

                            <select
                                value={filters.sort}
                                onChange={(e) =>
                                    updateFilters({
                                        sort: e.target.value as ProductSortOption,
                                    })
                                }
                                aria-label="Sort products"
                                className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium text-foreground"
                            >
                                <option value="updated_desc">
                                    Recently updated
                                </option>
                                <option value="newest">Newest added</option>
                                <option value="name_asc">Name (A–Z)</option>
                                <option value="price_asc">
                                    Price: Low to high
                                </option>
                                <option value="price_desc">
                                    Price: High to low
                                </option>
                                <option value="stock_asc">
                                    Lowest stock first
                                </option>
                                {canViewCosts && (
                                    <>
                                        <option value="margin_asc">
                                            Lowest margin first
                                        </option>
                                        <option value="value_desc">
                                            Highest stock value
                                        </option>
                                    </>
                                )}
                            </select>

                            {hasActiveFilters && (
                                <button
                                    type="button"
                                    onClick={clearAllFilters}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-border px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                    <X className="h-3.5 w-3.5" />
                                    Reset
                                </button>
                            )}
                        </div>
                    </div>
                </section>

                {/* Empty State */}
                {filteredProducts.length === 0 ? (
                    <div className="editorial-card flex flex-col items-center justify-center rounded-2xl border border-border bg-card px-6 py-14 text-center">
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                            <Package className="h-5 w-5" />
                        </div>
                        <h2 className="mt-3 text-sm font-semibold text-foreground">
                            {hasActiveFilters
                                ? "No products match these filters"
                                : "Your catalog is empty"}
                        </h2>
                        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                            {hasActiveFilters
                                ? "Clear your search or switch tabs to see your other items."
                                : "Add your first product in seconds—just a name and selling price to start."}
                        </p>
                        <div className="mt-4">
                            {hasActiveFilters ? (
                                <button
                                    type="button"
                                    onClick={clearAllFilters}
                                    className="h-9 cursor-pointer rounded-lg border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-secondary"
                                >
                                    Clear filters
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={openAddProduct}
                                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-4 text-xs font-medium text-background"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add first product
                                </button>
                            )}
                        </div>
                    </div>
                ) : viewMode === "table" ? (
                    <div className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[740px] border-collapse text-left">
                                <thead>
                                    <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        {canViewCosts && (
                                            <th className="w-10 py-3 pl-4 pr-2">
                                                <input
                                                    type="checkbox"
                                                    checked={allVisibleSelected}
                                                    onChange={toggleSelectAll}
                                                    aria-label="Select all visible products"
                                                    className="h-3.5 w-3.5 rounded border-input accent-foreground"
                                                />
                                            </th>
                                        )}
                                        <th className="py-3 pl-4 pr-3">Product</th>
                                        <th className="px-3 py-3">Selling price</th>
                                        <th className="px-3 py-3">Shelf stock</th>
                                        {canViewCosts && (
                                            <th className="px-3 py-3">
                                                Cost & margin
                                            </th>
                                        )}
                                        <th className="py-3 pl-3 pr-4 text-right">
                                            Actions
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border text-sm">
                                    {filteredProducts.map((product) => {
                                        const isSelected =
                                            activeSelectedIds.includes(product.id);
                                        const defaultVariant = product.variants[0];
                                        const isEditingInline =
                                            product.isSimpleProduct &&
                                            defaultVariant &&
                                            inlinePriceVariantId ===
                                            defaultVariant.id;

                                        return (
                                            <tr
                                                key={product.id}
                                                className={`group transition-colors hover:bg-muted/30 ${isSelected ? "bg-accent/40" : ""
                                                    }`}
                                            >
                                                {canViewCosts && (
                                                    <td className="py-3.5 pl-4 pr-2 align-top">
                                                        <input
                                                            type="checkbox"
                                                            checked={isSelected}
                                                            onChange={() =>
                                                                toggleSelectOne(
                                                                    product.id,
                                                                )
                                                            }
                                                            aria-label={`Select ${product.name}`}
                                                            className="mt-1 h-3.5 w-3.5 rounded border-input accent-foreground"
                                                        />
                                                    </td>
                                                )}

                                                <td className="py-3.5 pl-4 pr-3 align-top">
                                                    <div className="flex items-start gap-3">
                                                        {product.imageUrl ? (
                                                            // eslint-disable-next-line @next/next/no-img-element
                                                            <img
                                                                src={product.imageUrl}
                                                                alt={product.name}
                                                                className="h-10 w-10 shrink-0 rounded-xl border border-border object-cover"
                                                            />
                                                        ) : (
                                                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-xs font-semibold text-muted-foreground">
                                                                {product.name
                                                                    .slice(0, 2)
                                                                    .toUpperCase()}
                                                            </div>
                                                        )}

                                                        <div className="min-w-0">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <Link
                                                                    href={`/products/${product.id}`}
                                                                    className="truncate font-semibold text-foreground hover:underline"
                                                                >
                                                                    {product.name}
                                                                </Link>
                                                                {product.status !==
                                                                    "ACTIVE" && (
                                                                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                                                                            {
                                                                                PRODUCT_STATUS_META[
                                                                                    product
                                                                                        .status
                                                                                ].label
                                                                            }
                                                                        </span>
                                                                    )}
                                                            </div>

                                                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                                                                {product.categoryName && (
                                                                    <span>
                                                                        {
                                                                            product.categoryName
                                                                        }
                                                                    </span>
                                                                )}
                                                                {product.type !==
                                                                    "PRODUCT" && (
                                                                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium">
                                                                            {product.type ===
                                                                                "SERVICE"
                                                                                ? "Service"
                                                                                : "Digital"}
                                                                        </span>
                                                                    )}
                                                                {product.hasPriceTiers && (
                                                                    <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
                                                                        Bulk prices
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {!product.isSimpleProduct && (
                                                                <div className="mt-1.5 flex flex-wrap gap-1">
                                                                    {product.variants
                                                                        .filter(
                                                                            (v) =>
                                                                                v.isActive,
                                                                        )
                                                                        .slice(0, 4)
                                                                        .map((v) => (
                                                                            <span
                                                                                key={
                                                                                    v.id
                                                                                }
                                                                                className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                                                            >
                                                                                {v.label}
                                                                                {v.trackStock && (
                                                                                    <span className="money ml-1 font-semibold text-foreground">
                                                                                        ({v.availableQuantity})
                                                                                    </span>
                                                                                )}
                                                                            </span>
                                                                        ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>

                                                <td className="px-3 py-3.5 align-top">
                                                    {isEditingInline ? (
                                                        <div className="flex items-center gap-1.5">
                                                            <NairaInput
                                                                compact
                                                                autoFocus
                                                                valueKobo={
                                                                    inlinePriceKobo
                                                                }
                                                                onChangeKobo={
                                                                    setInlinePriceKobo
                                                                }
                                                                className="w-28"
                                                            />
                                                            <button
                                                                type="button"
                                                                disabled={isMutating}
                                                                onClick={() =>
                                                                    saveInlinePrice(
                                                                        product,
                                                                    )
                                                                }
                                                                aria-label="Save price"
                                                                className="rounded-lg bg-foreground p-1.5 text-background"
                                                            >
                                                                <Check className="h-3.5 w-3.5" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setInlinePriceVariantId(
                                                                        null,
                                                                    )
                                                                }
                                                                aria-label="Cancel price edit"
                                                                className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-secondary"
                                                            >
                                                                <X className="h-3.5 w-3.5" />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-1.5">
                                                            <div>
                                                                <p className="money font-semibold text-foreground">
                                                                    {formatPriceRange(
                                                                        product.minSellingPriceKobo,
                                                                        product.maxSellingPriceKobo,
                                                                    )}
                                                                </p>
                                                                {product.isSimpleProduct &&
                                                                    defaultVariant?.compareAtPriceKobo &&
                                                                    defaultVariant.compareAtPriceKobo >
                                                                    defaultVariant.sellingPriceKobo && (
                                                                        <p className="money text-[11px] text-muted-foreground line-through">
                                                                            {formatNairaCompact(
                                                                                defaultVariant.compareAtPriceKobo,
                                                                            )}
                                                                        </p>
                                                                    )}
                                                            </div>
                                                            {product.isSimpleProduct && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        startInlinePriceEdit(
                                                                            product,
                                                                        )
                                                                    }
                                                                    title="Quick-edit price"
                                                                    className="cursor-pointer rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-secondary hover:text-foreground group-hover:opacity-100"
                                                                >
                                                                    <Pencil className="h-3 w-3" />
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>

                                                <td className="px-3 py-3.5 align-top">
                                                    <StockHealthBar
                                                        compact
                                                        trackStock={
                                                            product.tracksAnyStock
                                                        }
                                                        availableQuantity={
                                                            product.totalAvailableQuantity
                                                        }
                                                        reservedQuantity={
                                                            product.totalReservedQuantity
                                                        }
                                                        lowStockThreshold={
                                                            product.isSimpleProduct
                                                                ? (defaultVariant?.lowStockThreshold ??
                                                                    null)
                                                                : null
                                                        }
                                                        unit={product.unit}
                                                    />
                                                </td>

                                                {canViewCosts && (
                                                    <td className="px-3 py-3.5 align-top">
                                                        {product.hasMissingCost ? (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                                                                <AlertTriangle className="h-3 w-3" />
                                                                Cost not set
                                                            </span>
                                                        ) : (
                                                            <div>
                                                                {product.isSimpleProduct &&
                                                                    defaultVariant?.costPriceKobo !==
                                                                    null && (
                                                                        <p className="money text-xs font-medium text-foreground">
                                                                            Cost{" "}
                                                                            {formatNairaCompact(
                                                                                defaultVariant.costPriceKobo,
                                                                            )}
                                                                        </p>
                                                                    )}
                                                                {product.lowestMarginPercent !==
                                                                    null && (
                                                                        <p
                                                                            className={`money text-[11px] font-semibold ${product.lowestMarginPercent <
                                                                                    0
                                                                                    ? "text-destructive"
                                                                                    : product.lowestMarginPercent <
                                                                                        20
                                                                                        ? "text-warning"
                                                                                        : "text-success"
                                                                                }`}
                                                                        >
                                                                            {
                                                                                product.lowestMarginPercent
                                                                            }
                                                                            % margin
                                                                        </p>
                                                                    )}
                                                            </div>
                                                        )}
                                                    </td>
                                                )}

                                                <td className="py-3.5 pl-3 pr-4 align-top">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        {canViewCosts &&
                                                            product.tracksAnyStock && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        openRestockForProduct(
                                                                            product,
                                                                        )
                                                                    }
                                                                    className="cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                                                                >
                                                                    Restock
                                                                </button>
                                                            )}

                                                        <WhatsAppCopyButton
                                                            variant="icon"
                                                            product={product}
                                                        />

                                                        <DropdownMenu>
                                                            <DropdownMenuTrigger
                                                                aria-label={`More actions for ${product.name}`}
                                                                className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border bg-card p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus:outline-none"
                                                            >
                                                                <MoreHorizontal className="h-3.5 w-3.5" />
                                                            </DropdownMenuTrigger>
                                                            <DropdownMenuContent
                                                                align="end"
                                                                className="w-48 rounded-xl border border-border p-1.5"
                                                            >
                                                                <DropdownMenuItem
                                                                    onClick={() =>
                                                                        router.push(
                                                                            `/products/${product.id}`,
                                                                        )
                                                                    }
                                                                    className="cursor-pointer rounded-lg"
                                                                >
                                                                    <ArrowUpRight className="mr-2 h-3.5 w-3.5" />
                                                                    Open product page
                                                                </DropdownMenuItem>
                                                                <DropdownMenuItem
                                                                    onClick={() =>
                                                                        openEditProduct(
                                                                            product,
                                                                        )
                                                                    }
                                                                    className="cursor-pointer rounded-lg"
                                                                >
                                                                    <Pencil className="mr-2 h-3.5 w-3.5" />
                                                                    Edit details
                                                                </DropdownMenuItem>
                                                                {product.tracksAnyStock && (
                                                                    <DropdownMenuItem
                                                                        onClick={() =>
                                                                            openAdjustForProduct(
                                                                                product,
                                                                            )
                                                                        }
                                                                        className="cursor-pointer rounded-lg"
                                                                    >
                                                                        <SlidersHorizontal className="mr-2 h-3.5 w-3.5" />
                                                                        Fix shelf count
                                                                    </DropdownMenuItem>
                                                                )}
                                                                <DropdownMenuSeparator />
                                                                <DropdownMenuItem
                                                                    disabled={isMutating}
                                                                    onClick={() =>
                                                                        handleDuplicate(
                                                                            product,
                                                                        )
                                                                    }
                                                                    className="cursor-pointer rounded-lg"
                                                                >
                                                                    <CopyPlus className="mr-2 h-3.5 w-3.5" />
                                                                    Duplicate as draft
                                                                </DropdownMenuItem>
                                                            </DropdownMenuContent>
                                                        </DropdownMenu>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {filteredProducts.map((product) => (
                            <div
                                key={product.id}
                                className="editorial-card flex flex-col overflow-hidden rounded-2xl border border-border bg-card"
                            >
                                <Link
                                    href={`/products/${product.id}`}
                                    className="relative block aspect-[4/3] w-full bg-secondary/60"
                                >
                                    {product.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={product.imageUrl}
                                            alt={product.name}
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-muted-foreground/40">
                                            {product.name.slice(0, 2).toUpperCase()}
                                        </div>
                                    )}
                                    {product.status !== "ACTIVE" && (
                                        <span className="absolute left-2.5 top-2.5 rounded-full bg-card/90 px-2 py-0.5 text-[10px] font-semibold uppercase text-foreground shadow-xs">
                                            {PRODUCT_STATUS_META[product.status].label}
                                        </span>
                                    )}
                                </Link>

                                <div className="flex flex-1 flex-col p-4">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <Link
                                                href={`/products/${product.id}`}
                                                className="block truncate text-sm font-semibold text-foreground hover:underline"
                                            >
                                                {product.name}
                                            </Link>
                                            <p className="text-[11px] text-muted-foreground">
                                                {product.categoryName ?? "Uncategorized"}
                                            </p>
                                        </div>
                                        <WhatsAppCopyButton
                                            variant="icon"
                                            product={product}
                                        />
                                    </div>

                                    <p className="money mt-2.5 text-base font-bold text-foreground">
                                        {formatPriceRange(
                                            product.minSellingPriceKobo,
                                            product.maxSellingPriceKobo,
                                        )}
                                    </p>

                                    <div className="mt-3">
                                        <StockHealthBar
                                            compact
                                            trackStock={product.tracksAnyStock}
                                            availableQuantity={
                                                product.totalAvailableQuantity
                                            }
                                            reservedQuantity={
                                                product.totalReservedQuantity
                                            }
                                            unit={product.unit}
                                        />
                                    </div>

                                    <div className="mt-4 flex items-center gap-1.5 border-t border-border pt-3">
                                        {canViewCosts && product.tracksAnyStock && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    openRestockForProduct(product)
                                                }
                                                className="flex-1 cursor-pointer rounded-lg bg-secondary py-1.5 text-xs font-medium text-foreground hover:bg-secondary/80"
                                            >
                                                Restock
                                            </button>
                                        )}
                                        <Link
                                            href={`/products/${product.id}`}
                                            className="flex-1 rounded-lg border border-border py-1.5 text-center text-xs font-medium text-foreground hover:bg-secondary"
                                        >
                                            Manage
                                        </Link>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <ProductsPrintSheet
                businessName={businessName}
                products={filteredProducts}
            />

            {canViewCosts && (
                <BulkActionsBar
                    selectedIds={activeSelectedIds}
                    categories={categories}
                    onClearSelection={() => setSelectedIds([])}
                    onComplete={() => {
                        setSelectedIds([]);
                        router.refresh();
                    }}
                />
            )}

            <ProductFormSheet
                open={productSheetOpen}
                onClose={() => setProductSheetOpen(false)}
                categories={categories}
                canViewCosts={canViewCosts}
                initialProduct={editingProduct}
                onSuccess={() => router.refresh()}
            />

            {canViewCosts && (
                <RestockSheet
                    open={restockSheetOpen}
                    onClose={() => setRestockSheetOpen(false)}
                    initialVariant={restockTarget}
                    availableVariants={restockableVariants}
                    suppliers={suppliers}
                    accounts={accounts}
                    onSuccess={() => router.refresh()}
                />
            )}

            <AdjustStockSheet
                open={adjustTarget !== null}
                onClose={() => setAdjustTarget(null)}
                target={adjustTarget}
                onSuccess={() => router.refresh()}
            />
        </>
    );
}