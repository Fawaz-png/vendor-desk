"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    Archive,
    ArrowLeft,
    CopyPlus,
    DollarSign,
    MoreHorizontal,
    Pencil,
    Plus,
    RotateCcw,
    SlidersHorizontal,
    Trash2,
    Truck,
} from "lucide-react";
import { toast } from "sonner";
import { QuickTip } from "@/shared/components/quick-tip";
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
import {
    archiveProductAction,
    deleteProductAction,
    duplicateProductAction,
    restoreProductAction,
    reverseRestockAction,
} from "../actions";
import {
    MOVEMENT_REASON_META,
    PRODUCT_STATUS_META,
    PRODUCT_TYPE_META,
} from "../constants";
import type { getProductDetail } from "../queries";
import {
    AdjustStockSheet,
    type AdjustableVariantTarget,
} from "./adjust-stock-sheet";
import {
    CorrectCostSheet,
    type CorrectCostTarget,
} from "./correct-cost-sheet";
import {
    ProductFormSheet,
    type CategoryOption,
} from "./product-form-sheet";
import {
    RestockSheet,
    type RestockAccountOption,
    type RestockSupplierOption,
    type RestockableVariantOption,
} from "./restock-sheet";
import { StockHealthBar } from "./stock-health-bar";
import {
    VariantFormSheet,
    type EditableVariantTarget,
} from "./variant-form-sheet";
import { WhatsAppCopyButton } from "./whatsapp-copy-button";

type ProductDetail = NonNullable<Awaited<ReturnType<typeof getProductDetail>>>;

type ProductDetailWorkspaceProps = {
    product: ProductDetail;
    canDeleteProducts: boolean;
    categories: CategoryOption[];
    suppliers: RestockSupplierOption[];
    accounts: RestockAccountOption[];
    restockableVariants: RestockableVariantOption[];
};

export function ProductDetailWorkspace({
    product,
    canDeleteProducts,
    categories,
    suppliers,
    accounts,
    restockableVariants,
}: ProductDetailWorkspaceProps) {
    const router = useRouter();
    const canViewCosts = product.canViewCosts;

    const [editProductOpen, setEditProductOpen] = useState(false);
    const [variantSheetOpen, setVariantSheetOpen] = useState(false);
    const [editingVariant, setEditingVariant] =
        useState<EditableVariantTarget | null>(null);
    const [restockTarget, setRestockTarget] =
        useState<RestockableVariantOption | null>(null);
    const [adjustTarget, setAdjustTarget] =
        useState<AdjustableVariantTarget | null>(null);
    const [costTarget, setCostTarget] = useState<CorrectCostTarget | null>(null);
    const [undoMovementId, setUndoMovementId] = useState<string | null>(null);
    const [undoNote, setUndoNote] = useState("");
    const [isPending, startTransition] = useTransition();

    const variantNameById = new Map(
        product.variants.map((variant) => [
            variant.id,
            variant.isDefault ? product.name : variant.label,
        ]),
    );
    const activeVariants = product.variants.filter((variant) => variant.isActive);
    const pool = activeVariants.length > 0 ? activeVariants : product.variants;
    const minPrice =
        pool.length > 0
            ? Math.min(...pool.map((variant) => variant.sellingPriceKobo))
            : 0;
    const maxPrice =
        pool.length > 0
            ? Math.max(...pool.map((variant) => variant.sellingPriceKobo))
            : 0;
    const trackedVariants = activeVariants.filter((variant) => variant.trackStock);
    const totalOnShelf = trackedVariants.reduce(
        (sum, variant) => sum + variant.stockQuantity,
        0,
    );
    const totalAvailable = trackedVariants.reduce(
        (sum, variant) => sum + variant.availableQuantity,
        0,
    );
    const totalRetailValueKobo = trackedVariants.reduce(
        (sum, variant) =>
            sum + Math.max(0, variant.stockQuantity) * variant.sellingPriceKobo,
        0,
    );
    const totalCostValueKobo = canViewCosts
        ? trackedVariants.reduce(
              (sum, variant) => sum + (variant.stockValueKobo ?? 0),
              0,
          )
        : null;

    function handleDuplicate() {
        startTransition(async () => {
            const result = await duplicateProductAction({
                productId: product.id,
            });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            toast.success("A copy was added as a draft");
            router.push("/products");
        });
    }

    function handleToggleArchive() {
        startTransition(async () => {
            const restoring = product.status === "ARCHIVED";
            const result = restoring
                ? await restoreProductAction({ productId: product.id })
                : await archiveProductAction({ productId: product.id });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            toast.success(
                restoring ? "Item restored to your shop" : "Item archived",
            );
            router.refresh();
        });
    }

    function handlePermanentDelete() {
        const confirmed = window.confirm(
            `Permanently delete "${product.name}"?\n\nThis can only be done if the item has no stock or sales history. If it has history, archive it instead so your records stay accurate.`,
        );
        if (!confirmed) return;

        startTransition(async () => {
            const result = await deleteProductAction({ productId: product.id });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            if (result.data.photoCleanupFailed) {
                toast.warning(
                    `"${result.data.productName}" was deleted, but its photo could not be removed. Please contact support.`,
                );
            } else {
                toast.success(`"${result.data.productName}" permanently deleted`);
            }
            router.push("/products");
        });
    }

    function handleConfirmUndo(movementId: string) {
        if (undoNote.trim().length < 3) {
            toast.error("Enter a short reason (at least 3 characters).");
            return;
        }
        startTransition(async () => {
            const result = await reverseRestockAction({
                movementId,
                reasonNote: undoNote.trim(),
            });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            toast.success("Stock purchase undone");
            setUndoMovementId(null);
            setUndoNote("");
            router.refresh();
        });
    }

    function openRestockForVariant(variant: ProductDetail["variants"][number]) {
        setRestockTarget({
            variantId: variant.id,
            productId: product.id,
            productName: product.name,
            variantLabel: variant.label,
            isDefault: variant.isDefault,
            unit: product.unit,
            stockQuantity: variant.stockQuantity,
            costPriceKobo: variant.costPriceKobo,
        });
    }

    function openAdjustForVariant(variant: ProductDetail["variants"][number]) {
        setAdjustTarget({
            variantId: variant.id,
            productName: product.name,
            variantLabel: variant.label,
            isDefault: variant.isDefault,
            unit: product.unit,
            stockQuantity: variant.stockQuantity,
            reservedQuantity: variant.reservedQuantity,
        });
    }

    function openEditVariant(variant: ProductDetail["variants"][number]) {
        setEditingVariant({
            id: variant.id,
            label: variant.label,
            sku: variant.sku,
            isDefault: variant.isDefault,
            sellingPriceKobo: variant.sellingPriceKobo,
            compareAtPriceKobo: variant.compareAtPriceKobo,
            costPriceKobo: variant.costPriceKobo,
            trackStock: variant.trackStock,
            allowBackorder: variant.allowBackorder,
            lowStockThreshold: variant.lowStockThreshold,
            isActive: variant.isActive,
            priceTiers: variant.priceTiers.map((tier) => ({
                minQty: tier.minQty,
                unitPriceKobo: tier.unitPriceKobo,
                label: tier.label,
            })),
        });
        setVariantSheetOpen(true);
    }

    const primaryTrackedVariant =
        trackedVariants[0] ?? product.variants.find((variant) => variant.trackStock);

    return (
        <div className="space-y-6 pb-16">
            <Link
                href="/products"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to my items
            </Link>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-4">
                    {product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={product.imageUrl}
                            alt={product.name}
                            className="h-16 w-16 shrink-0 rounded-2xl border border-border object-cover"
                        />
                    ) : (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-border bg-secondary text-lg font-bold text-muted-foreground">
                            {product.name.slice(0, 2).toUpperCase()}
                        </div>
                    )}

                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                {product.name}
                            </h1>
                            <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                    product.status === "ACTIVE"
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-secondary text-muted-foreground"
                                }`}
                            >
                                {PRODUCT_STATUS_META[product.status].label}
                            </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {PRODUCT_TYPE_META[product.type].label}
                            {product.categoryName
                                ? ` · ${product.categoryName}`
                                : ""}
                            {product.unit ? ` · Sold per ${product.unit}` : ""}
                        </p>
                        {product.description && (
                            <p className="mt-2 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                                {product.description}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <WhatsAppCopyButton product={product} />
                    {canViewCosts && primaryTrackedVariant && (
                        <button
                            type="button"
                            onClick={() =>
                                openRestockForVariant(primaryTrackedVariant)
                            }
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
                        >
                            <Truck className="h-3.5 w-3.5" />
                            Add stock
                        </button>
                    )}

                    <DropdownMenu>
                        <DropdownMenuTrigger
                            aria-label="More item actions"
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary focus:outline-none"
                        >
                            <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            className="w-48 rounded-xl border border-border p-1.5"
                        >
                            <DropdownMenuItem
                                onClick={() => setEditProductOpen(true)}
                                className="cursor-pointer rounded-lg"
                            >
                                <Pencil className="mr-2 h-3.5 w-3.5" />
                                Edit item details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                disabled={isPending}
                                onClick={handleDuplicate}
                                className="cursor-pointer rounded-lg"
                            >
                                <CopyPlus className="mr-2 h-3.5 w-3.5" />
                                Make a copy
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                disabled={isPending}
                                onClick={handleToggleArchive}
                                className="cursor-pointer rounded-lg text-destructive focus:text-destructive"
                            >
                                <Archive className="mr-2 h-3.5 w-3.5" />
                                {product.status === "ARCHIVED"
                                    ? "Restore item to shop"
                                    : "Archive item"}
                            </DropdownMenuItem>
                            {canDeleteProducts && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        disabled={isPending}
                                        onClick={handlePermanentDelete}
                                        className="cursor-pointer rounded-lg text-destructive focus:text-destructive"
                                    >
                                        <Trash2 className="mr-2 h-3.5 w-3.5" />
                                        Delete permanently
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            <div className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                <div
                    className={`grid grid-cols-2 divide-x divide-y divide-border sm:divide-y-0 ${
                        canViewCosts ? "sm:grid-cols-4" : "sm:grid-cols-3"
                    }`}
                >
                    <div className="px-4 py-3.5">
                        <p className="text-[11px] font-medium text-muted-foreground">
                            Selling price
                        </p>
                        <p className="money mt-1 text-lg font-semibold text-foreground">
                            {formatPriceRange(minPrice, maxPrice)}
                        </p>
                    </div>
                    <div className="px-4 py-3.5">
                        <p className="text-[11px] font-medium text-muted-foreground">
                            Shelf stock
                        </p>
                        <p className="money mt-1 text-lg font-semibold text-foreground">
                            {trackedVariants.length > 0
                                ? `${totalAvailable} available`
                                : "Not tracked"}
                        </p>
                        {trackedVariants.length > 0 &&
                            totalOnShelf !== totalAvailable && (
                                <p className="text-[11px] text-muted-foreground">
                                    {totalOnShelf} on shelf ·{" "}
                                    {totalOnShelf - totalAvailable} set aside for orders
                                </p>
                            )}
                    </div>
                    <div className="px-4 py-3.5">
                        <p className="text-[11px] font-medium text-muted-foreground">
                            Options for sale
                        </p>
                        <p className="money mt-1 text-lg font-semibold text-foreground">
                            {activeVariants.length}
                        </p>
                    </div>
                    {canViewCosts && (
                        <div className="px-4 py-3.5">
                            <p className="text-[11px] font-medium text-muted-foreground">
                                Total selling value of stock
                            </p>
                            <p className="money mt-1 text-lg font-semibold text-foreground">
                                {formatNairaCompact(totalRetailValueKobo)}
                            </p>
                            <p className="money text-[11px] text-muted-foreground">
                                What you paid:{" "}
                                {formatNairaCompact(totalCostValueKobo ?? 0)}
                            </p>
                        </div>
                    )}
                </div>
            </div>
            {canViewCosts && (
                <QuickTip>
                    Selling value is what the items could sell for at today’s
                    prices. “What you paid” is their purchase cost; other
                    business expenses are not included.
                </QuickTip>
            )}

            <section className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
                    <div>
                        <h2 className="text-sm font-semibold text-foreground">
                            {product.isSimpleProduct
                                ? "Pricing & shelf stock"
                                : "Options, pricing & stock"}
                        </h2>
                        <p className="text-[11px] text-muted-foreground">
                            Set prices and stock counts for each choice, like a
                            size or colour.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setEditingVariant(null);
                            setVariantSheetOpen(true);
                        }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Add option
                    </button>
                </div>

                <div className="space-y-3 p-3 sm:hidden">
                    {product.variants.map((variant) => (
                        <article
                            key={variant.id}
                            className={`rounded-xl border border-border bg-card p-3 ${
                                variant.isActive ? "" : "bg-muted/30 opacity-75"
                            }`}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-sm font-semibold text-foreground">
                                            {product.isSimpleProduct
                                                ? product.name
                                                : variant.label}
                                        </h3>
                                        {!variant.isActive && (
                                            <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                                                Inactive
                                            </span>
                                        )}
                                    </div>
                                    {variant.sku && (
                                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                            {variant.sku}
                                        </p>
                                    )}
                                </div>
                                <DropdownMenu>
                                    <DropdownMenuTrigger
                                        aria-label={`Actions for ${variant.label}`}
                                        className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
                                    >
                                        <MoreHorizontal className="h-4 w-4" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                        align="end"
                                        className="w-48 rounded-xl border border-border p-1.5"
                                    >
                                        <DropdownMenuItem
                                            onClick={() => openEditVariant(variant)}
                                            className="cursor-pointer rounded-lg"
                                        >
                                            <Pencil className="mr-2 h-3.5 w-3.5" />
                                            Edit option
                                        </DropdownMenuItem>
                                        {variant.trackStock && (
                                            <DropdownMenuItem
                                                onClick={() => openAdjustForVariant(variant)}
                                                className="cursor-pointer rounded-lg"
                                            >
                                                <SlidersHorizontal className="mr-2 h-3.5 w-3.5" />
                                                Fix shelf count
                                            </DropdownMenuItem>
                                        )}
                                        {canViewCosts && (
                                            <DropdownMenuItem
                                                onClick={() =>
                                                    setCostTarget({
                                                        variantId: variant.id,
                                                        productName: product.name,
                                                        variantLabel: variant.label,
                                                        isDefault: variant.isDefault,
                                                        currentCostKobo: variant.costPriceKobo,
                                                    })
                                                }
                                                className="cursor-pointer rounded-lg"
                                            >
                                                <DollarSign className="mr-2 h-3.5 w-3.5" />
                                                Update purchase price
                                            </DropdownMenuItem>
                                        )}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>

                            {variant.priceTiers.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                    {variant.priceTiers.map((tier) => (
                                        <span
                                            key={tier.id}
                                            className="money rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                                        >
                                            {tier.minQty}+ @{" "}
                                            {formatNairaCompact(tier.unitPriceKobo)}
                                            {tier.label ? ` (${tier.label})` : ""}
                                        </span>
                                    ))}
                                </div>
                            )}

                            <div className="mt-3 grid grid-cols-2 gap-3">
                                <div>
                                    <p className="text-[11px] text-muted-foreground">
                                        Selling price
                                    </p>
                                    <p className="money mt-0.5 text-sm font-semibold text-foreground">
                                        {formatNairaCompact(variant.sellingPriceKobo)}
                                    </p>
                                    {variant.compareAtPriceKobo !== null &&
                                        variant.compareAtPriceKobo > variant.sellingPriceKobo && (
                                            <p className="money text-[11px] text-muted-foreground line-through">
                                                {formatNairaCompact(variant.compareAtPriceKobo)}
                                            </p>
                                        )}
                                </div>
                                <div>
                                    <p className="mb-1 text-[11px] text-muted-foreground">
                                        Shelf stock
                                    </p>
                                    <StockHealthBar
                                        compact
                                        trackStock={variant.trackStock}
                                        availableQuantity={variant.availableQuantity}
                                        reservedQuantity={variant.reservedQuantity}
                                        lowStockThreshold={variant.lowStockThreshold}
                                        unit={product.unit}
                                    />
                                </div>
                            </div>

                            {canViewCosts && (
                                <div className="mt-3 border-t border-border pt-3">
                                    {variant.costPriceKobo === null ? (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setCostTarget({
                                                    variantId: variant.id,
                                                    productName: product.name,
                                                    variantLabel: variant.label,
                                                    isDefault: variant.isDefault,
                                                    currentCostKobo: null,
                                                })
                                            }
                                            className="inline-flex min-h-10 items-center gap-1 rounded-full bg-amber-50 px-3 text-xs font-medium text-amber-800"
                                        >
                                            <AlertTriangle className="h-3.5 w-3.5" />
                                            Add purchase price
                                        </button>
                                    ) : (
                                        <div className="flex items-baseline justify-between gap-2 text-xs">
                                            <span className="text-muted-foreground">
                                                Cost {formatNairaCompact(variant.costPriceKobo)}
                                            </span>
                                            {variant.marginPercent !== null && (
                                                <span
                                                    className={`money font-semibold ${
                                                        variant.marginPercent < 0
                                                            ? "text-destructive"
                                                            : variant.marginPercent < 20
                                                              ? "text-warning"
                                                              : "text-success"
                                                    }`}
                                                >
                                                    {variant.marginPercent}% left after item cost
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {canViewCosts && variant.trackStock && (
                                <button
                                    type="button"
                                    onClick={() => openRestockForVariant(variant)}
                                    className="mt-3 min-h-10 w-full cursor-pointer rounded-lg bg-foreground px-3 text-xs font-medium text-background hover:opacity-90"
                                >
                                    Add stock
                                </button>
                            )}
                        </article>
                    ))}
                </div>

                <div className="hidden overflow-x-auto sm:block">
                    <table className="w-full min-w-[680px] border-collapse text-left">
                        <thead>
                            <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                <th className="py-3 pl-5 pr-3">Option</th>
                                <th className="px-3 py-3">Price</th>
                                <th className="px-3 py-3">Shelf stock</th>
                                {canViewCosts && (
                                    <th className="px-3 py-3">Cost &amp; profit</th>
                                )}
                                <th className="py-3 pl-3 pr-5 text-right">
                                    Actions
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border text-sm">
                            {product.variants.map((variant) => (
                                <tr
                                    key={variant.id}
                                    className={
                                        variant.isActive
                                            ? ""
                                            : "bg-muted/30 opacity-65"
                                    }
                                >
                                    <td className="py-3.5 pl-5 pr-3 align-top">
                                        <div className="flex items-center gap-2">
                                            <span className="font-semibold text-foreground">
                                                {product.isSimpleProduct
                                                    ? product.name
                                                    : variant.label}
                                            </span>
                                            {!variant.isActive && (
                                                <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                                                    Inactive
                                                </span>
                                            )}
                                        </div>
                                        {variant.sku && (
                                            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                                {variant.sku}
                                            </p>
                                        )}
                                        {variant.priceTiers.length > 0 && (
                                            <div className="mt-1.5 flex flex-wrap gap-1">
                                                {variant.priceTiers.map((tier) => (
                                                    <span
                                                        key={tier.id}
                                                        className="money rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground"
                                                    >
                                                        {tier.minQty}+ @{" "}
                                                        {formatNairaCompact(
                                                            tier.unitPriceKobo,
                                                        )}
                                                        {tier.label
                                                            ? ` (${tier.label})`
                                                            : ""}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </td>

                                    <td className="px-3 py-3.5 align-top">
                                        <p className="money font-semibold text-foreground">
                                            {formatNairaCompact(
                                                variant.sellingPriceKobo,
                                            )}
                                        </p>
                                        {variant.compareAtPriceKobo !== null &&
                                            variant.compareAtPriceKobo >
                                                variant.sellingPriceKobo && (
                                                <p className="money text-[11px] text-muted-foreground line-through">
                                                    {formatNairaCompact(
                                                        variant.compareAtPriceKobo,
                                                    )}
                                                </p>
                                            )}
                                    </td>

                                    <td className="px-3 py-3.5 align-top">
                                        <StockHealthBar
                                            compact
                                            trackStock={variant.trackStock}
                                            availableQuantity={
                                                variant.availableQuantity
                                            }
                                            reservedQuantity={
                                                variant.reservedQuantity
                                            }
                                            lowStockThreshold={
                                                variant.lowStockThreshold
                                            }
                                            unit={product.unit}
                                        />
                                    </td>

                                    {canViewCosts && (
                                        <td className="px-3 py-3.5 align-top">
                                            {variant.costPriceKobo === null ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setCostTarget({
                                                            variantId: variant.id,
                                                            productName:
                                                                product.name,
                                                            variantLabel:
                                                                variant.label,
                                                            isDefault:
                                                                variant.isDefault,
                                                            currentCostKobo:
                                                                null,
                                                        })
                                                    }
                                                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                                                >
                                                    <AlertTriangle className="h-3 w-3" />
                                                    Set cost
                                                </button>
                                            ) : (
                                                <div>
                                                    <p className="money text-xs font-medium text-foreground">
                                                        {formatNairaCompact(
                                                            variant.costPriceKobo,
                                                        )}
                                                    </p>
                                                    {variant.marginPercent !==
                                                        null && (
                                                        <p
                                                            className={`money text-[11px] font-semibold ${
                                                                variant.marginPercent <
                                                                0
                                                                    ? "text-destructive"
                                                                    : variant.marginPercent <
                                                                        20
                                                                      ? "text-warning"
                                                                      : "text-success"
                                                            }`}
                                                        >
                                                            {
                                                                variant.marginPercent
                                                            }
                                                            % left after item cost
                                                        </p>
                                                    )}
                                                </div>
                                            )}
                                        </td>
                                    )}

                                    <td className="py-3.5 pl-3 pr-5 align-top">
                                        <div className="flex items-center justify-end gap-1.5">
                                            {canViewCosts &&
                                                variant.trackStock && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            openRestockForVariant(
                                                                variant,
                                                            )
                                                        }
                                                        className="cursor-pointer rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                                                    >
                                                        Add stock
                                                    </button>
                                                )}

                                            <DropdownMenu>
                                                <DropdownMenuTrigger
                                                    aria-label={`Actions for ${variant.label}`}
                                                    className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border bg-card p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none"
                                                >
                                                    <MoreHorizontal className="h-3.5 w-3.5" />
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent
                                                    align="end"
                                                    className="w-44 rounded-xl border border-border p-1.5"
                                                >
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            openEditVariant(
                                                                variant,
                                                            )
                                                        }
                                                        className="cursor-pointer rounded-lg"
                                                    >
                                                        <Pencil className="mr-2 h-3.5 w-3.5" />
                                                        Edit option
                                                    </DropdownMenuItem>
                                                    {variant.trackStock && (
                                                        <DropdownMenuItem
                                                            onClick={() =>
                                                                openAdjustForVariant(
                                                                    variant,
                                                                )
                                                            }
                                                            className="cursor-pointer rounded-lg"
                                                        >
                                                            <SlidersHorizontal className="mr-2 h-3.5 w-3.5" />
                                                            Fix shelf count
                                                        </DropdownMenuItem>
                                                    )}
                                                    {canViewCosts && (
                                                        <DropdownMenuItem
                                                            onClick={() =>
                                                                setCostTarget({
                                                                    variantId:
                                                                        variant.id,
                                                                    productName:
                                                                        product.name,
                                                                    variantLabel:
                                                                        variant.label,
                                                                    isDefault:
                                                                        variant.isDefault,
                                                                    currentCostKobo:
                                                                        variant.costPriceKobo,
                                                                })
                                                            }
                                                            className="cursor-pointer rounded-lg"
                                                        >
                                                            <DollarSign className="mr-2 h-3.5 w-3.5" />
                                                            Update purchase price
                                                        </DropdownMenuItem>
                                                    )}
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>

            <section className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                <div className="border-b border-border px-5 py-3.5">
                    <h2 className="text-sm font-semibold text-foreground">
                        Stock history
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                        Every restock, sale, count fix, and reversal recorded for
                        this product.
                    </p>
                </div>

                {product.movements.length === 0 ? (
                    <div className="px-5 py-10 text-center text-xs text-muted-foreground">
                        No stock movements recorded yet.
                    </div>
                ) : (
                    <div className="divide-y divide-border">
                        {product.movements.map((movement) => {
                            const meta = MOVEMENT_REASON_META[movement.reason];
                            const isPositive = movement.changeQty > 0;
                            const isUndoingThis =
                                undoMovementId === movement.id;

                            return (
                                <div
                                    key={movement.id}
                                    className="px-5 py-3.5"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0 space-y-0.5">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className={`money rounded-md px-2 py-0.5 text-xs font-semibold ${
                                                        isPositive
                                                            ? "bg-emerald-50 text-emerald-700"
                                                            : "bg-rose-50 text-rose-700"
                                                    }`}
                                                >
                                                    {isPositive
                                                        ? `+${movement.changeQty}`
                                                        : movement.changeQty}
                                                </span>
                                                <span className="text-xs font-semibold text-foreground">
                                                    {meta.label}
                                                </span>
                                                {!product.isSimpleProduct && (
                                                    <span className="text-xs text-muted-foreground">
                                                        ·{" "}
                                                        {variantNameById.get(
                                                            movement.variantId,
                                                        ) ?? ""}
                                                    </span>
                                                )}
                                                {movement.isReversed && (
                                                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                        Reversed
                                                    </span>
                                                )}
                                            </div>
                                            {movement.note && (
                                                <p className="text-xs text-muted-foreground">
                                                    {movement.note}
                                                </p>
                                            )}
                                            <p className="text-[11px] text-muted-foreground">
                                                {new Date(
                                                    movement.createdAt,
                                                ).toLocaleString("en-NG", {
                                                    day: "numeric",
                                                    month: "short",
                                                    year: "numeric",
                                                    hour: "2-digit",
                                                    minute: "2-digit",
                                                })}
                                                {" · "}Balance after:{" "}
                                                <span className="money font-medium text-foreground">
                                                    {movement.balanceAfter}
                                                </span>
                                                {canViewCosts &&
                                                    movement.unitCostKobo !==
                                                        null && (
                                                        <>
                                                            {" · "}Unit cost:{" "}
                                                            <span className="money font-medium text-foreground">
                                                                {formatNairaCompact(
                                                                    movement.unitCostKobo,
                                                                )}
                                                            </span>
                                                        </>
                                                    )}
                                            </p>
                                        </div>

                                        {movement.canUndo &&
                                            !isUndoingThis && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setUndoMovementId(
                                                            movement.id,
                                                        );
                                                        setUndoNote("");
                                                    }}
                                                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                                                >
                                                    <RotateCcw className="h-3 w-3" />
                                                    Undo stock added
                                                </button>
                                            )}
                                    </div>

                                    {isUndoingThis && (
                                        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-secondary/40 p-3">
                                            <input
                                                type="text"
                                                value={undoNote}
                                                onChange={(event) =>
                                                    setUndoNote(
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Why undo this stock addition? (e.g. wrong count)"
                                                className="min-w-[220px] flex-1 rounded-lg border border-input bg-card px-3 py-1.5 text-xs text-foreground"
                                            />
                                            <button
                                                type="button"
                                                disabled={isPending}
                                                onClick={() =>
                                                    handleConfirmUndo(
                                                        movement.id,
                                                    )
                                                }
                                                className="h-8 cursor-pointer rounded-lg bg-destructive px-3 text-xs font-medium text-destructive-foreground disabled:opacity-50"
                                            >
                                                {isPending
                                                    ? "Reversing..."
                                                    : "Confirm undo"}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setUndoMovementId(null)
                                                }
                                                className="h-8 cursor-pointer rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            <ProductFormSheet
                open={editProductOpen}
                onClose={() => setEditProductOpen(false)}
                categories={categories}
                canViewCosts={canViewCosts}
                initialProduct={{
                    id: product.id,
                    name: product.name,
                    description: product.description,
                    categoryId: product.categoryId,
                    type: product.type,
                    status: product.status,
                    unit: product.unit,
                    imageUrl: product.imageUrl,
                }}
                onSuccess={() => router.refresh()}
            />

            <VariantFormSheet
                open={variantSheetOpen}
                onClose={() => setVariantSheetOpen(false)}
                productId={product.id}
                productType={product.type}
                isCurrentlySimpleProduct={product.isSimpleProduct}
                canViewCosts={canViewCosts}
                initialVariant={editingVariant}
                onSuccess={() => router.refresh()}
            />

            {canViewCosts && (
                <>
                    <RestockSheet
                        open={restockTarget !== null}
                        onClose={() => setRestockTarget(null)}
                        initialVariant={restockTarget}
                        availableVariants={restockableVariants}
                        suppliers={suppliers}
                        accounts={accounts}
                        onSuccess={() => router.refresh()}
                    />
                    <CorrectCostSheet
                        open={costTarget !== null}
                        onClose={() => setCostTarget(null)}
                        target={costTarget}
                        onSuccess={() => router.refresh()}
                    />
                </>
            )}

            <AdjustStockSheet
                open={adjustTarget !== null}
                onClose={() => setAdjustTarget(null)}
                target={adjustTarget}
                onSuccess={() => router.refresh()}
            />
        </div>
    );
}
