"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    ClipboardCheck,
    Download,
    Eye,
    EyeOff,
    FileSpreadsheet,
    FileText,
    History,
    Package,
    Printer,
    RotateCcw,
    Save,
    Search,
    Truck,
} from "lucide-react";
import { toast } from "sonner";
import {
    batchAdjustStockAction,
    listInventoryMovementsPageAction,
    reverseRestockAction,
} from "../actions";
import {
    MOVEMENT_REASON_META,
    type InventoryMovementReason,
} from "../constants";
import {
    exportInventoryMovements,
    exportTrackedInventory,
} from "../lib/export";
import type {
    getInventorySummary,
    listInventoryMovements,
} from "../queries";
import {
    AdjustStockSheet,
    type AdjustableVariantTarget,
} from "./adjust-stock-sheet";
import {
    CorrectCostSheet,
    type CorrectCostTarget,
} from "./correct-cost-sheet";
import {
    InventoryPrintSheet,
    type TrackedVariantRow,
} from "./inventory-print-sheet";
import type { CategoryOption } from "./product-form-sheet";
import {
    RestockSheet,
    type RestockableVariantOption,
    type RestockSupplierOption,
    type RestockAccountOption,
} from "./restock-sheet";
import { StockHealthBar } from "./stock-health-bar";
import { QuantityInput } from "@/shared/components/quantity-input";
import { QuickTip } from "@/shared/components/quick-tip";
import { formatNairaCompact, getActionErrorMessage } from "@/shared/lib/formatters";

type InventorySummary = Awaited<ReturnType<typeof getInventorySummary>>;
type MovementRow = Awaited<
    ReturnType<typeof listInventoryMovements>
>["items"][number];
type StocktakeReason =
    | "MANUAL_ADJUSTMENT"
    | "DAMAGE"
    | "PROMO_GIFT"
    | "THEFT_LOSS"
    | "RETURN";
type HistoryPeriod = "ALL" | "7D" | "30D" | "90D";
type StocktakeDraft = {
    actualCount: string;
    reason: StocktakeReason;
    note: string;
};
type InventoryWorkspaceProps = {
    businessName: string;
    canViewCosts: boolean;
    trackedVariants: TrackedVariantRow[];
    movements: MovementRow[];
    hasMoreMovements: boolean;
    nextMovementOffset: number | null;
    summary: InventorySummary;
    categories: CategoryOption[];
    suppliers: RestockSupplierOption[];
    accounts: RestockAccountOption[];
};

const STOCKTAKE_REASONS: StocktakeReason[] = [
    "MANUAL_ADJUSTMENT",
    "DAMAGE",
    "PROMO_GIFT",
    "THEFT_LOSS",
    "RETURN",
];

export function InventoryWorkspace({
    businessName,
    canViewCosts,
    trackedVariants,
    movements: initialMovements,
    hasMoreMovements: initialHasMoreMovements,
    nextMovementOffset: initialNextMovementOffset,
    summary,
    categories,
    suppliers,
    accounts,
}: InventoryWorkspaceProps) {
    const router = useRouter();
    const [activeTab, setActiveTab] = useState<
        "ALL_STOCK" | "ATTENTION" | "STOCKTAKE" | "HISTORY"
    >("ALL_STOCK");
    const [search, setSearch] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [reasonFilter, setReasonFilter] =
        useState<InventoryMovementReason | "ALL">("ALL");
    const [historyPeriod, setHistoryPeriod] = useState<HistoryPeriod>("ALL");
    const [movements, setMovements] = useState(initialMovements);
    const [hasMoreMovements, setHasMoreMovements] = useState(
        initialHasMoreMovements,
    );
    const [nextMovementOffset, setNextMovementOffset] = useState(
        initialNextMovementOffset,
    );
    const [hideValues, setHideValues] = useState(false);
    const [stocktakeDrafts, setStocktakeDrafts] = useState<
        Record<string, StocktakeDraft>
    >({});
    const [restockOpen, setRestockOpen] = useState(false);
    const [restockTarget, setRestockTarget] =
        useState<RestockableVariantOption | null>(null);
    const [adjustTarget, setAdjustTarget] =
        useState<AdjustableVariantTarget | null>(null);
    const [costTarget, setCostTarget] = useState<CorrectCostTarget | null>(null);
    const [undoMovementId, setUndoMovementId] = useState<string | null>(null);
    const [undoNote, setUndoNote] = useState("");
    const [isPending, startTransition] = useTransition();

    const restockableVariants = useMemo(
        () =>
            trackedVariants.map((variant) => ({
                variantId: variant.variantId,
                productId: variant.productId,
                productName: variant.productName,
                variantLabel: variant.variantLabel,
                isDefault: variant.isDefault,
                unit: variant.productUnit,
                stockQuantity: variant.stockQuantity,
                costPriceKobo: variant.costPriceKobo,
            })),
        [trackedVariants],
    );
    const totalUnitsOnShelf = useMemo(
        () =>
            trackedVariants.reduce(
                (total, variant) =>
                    total + Math.max(0, variant.stockQuantity),
                0,
            ),
        [trackedVariants],
    );
    const totalRetailValueKobo = useMemo(
        () =>
            trackedVariants.reduce(
                (total, variant) =>
                    total +
                    Math.max(0, variant.stockQuantity) *
                        variant.sellingPriceKobo,
                0,
            ),
        [trackedVariants],
    );
    const filteredVariants = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return trackedVariants.filter((variant) => {
            if (categoryId && variant.categoryId !== categoryId) return false;
            if (
                needle &&
                ![
                    variant.productName,
                    variant.variantLabel,
                    variant.sku ?? "",
                ].some((value) => value.toLowerCase().includes(needle))
            ) {
                return false;
            }
            return true;
        });
    }, [trackedVariants, categoryId, search]);
    const attentionVariants = useMemo(
        () =>
            filteredVariants
                .filter(
                    (variant) =>
                        variant.isOutOfStock ||
                        variant.isLowStock ||
                        variant.hasMissingCost,
                )
                .sort((a, b) => {
                    const rank = (state: "OUT" | "LOW" | "OK") =>
                        state === "OUT" ? 0 : state === "LOW" ? 1 : 2;
                    return (
                        rank(a.stockState) - rank(b.stockState) ||
                        a.availableQuantity - b.availableQuantity
                    );
                }),
        [filteredVariants],
    );
    const filteredMovements = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return movements.filter((movement) => {
            if (
                reasonFilter !== "ALL" &&
                movement.reason !== reasonFilter
            ) {
                return false;
            }
            return (
                !needle ||
                [
                    movement.productName,
                    movement.variantLabel,
                    movement.sku ?? "",
                    movement.note ?? "",
                ].some((value) => value.toLowerCase().includes(needle))
            );
        });
    }, [movements, reasonFilter, search]);
    const pendingStocktakeChanges = useMemo(
        () =>
            trackedVariants.flatMap((variant) => {
                const draft = stocktakeDrafts[variant.variantId];
                if (!draft || !/^\d+$/.test(draft.actualCount)) return [];
                const actualCount = Number(draft.actualCount);
                if (
                    !Number.isSafeInteger(actualCount) ||
                    actualCount === variant.stockQuantity
                ) {
                    return [];
                }
                return [{
                    variantId: variant.variantId,
                    actualCount,
                    reason: draft.reason,
                    note: draft.note.trim() || null,
                }];
            }),
        [trackedVariants, stocktakeDrafts],
    );

    function updateDraft(
        variant: TrackedVariantRow,
        patch: Partial<StocktakeDraft>,
    ) {
        setStocktakeDrafts((previous) => ({
            ...previous,
            [variant.variantId]: {
                ...(previous[variant.variantId] ?? {
                    actualCount: String(variant.stockQuantity),
                    reason: "MANUAL_ADJUSTMENT" as const,
                    note: "",
                }),
                ...patch,
            },
        }));
    }

    function saveStocktake() {
        if (pendingStocktakeChanges.length === 0) return;
        if (pendingStocktakeChanges.length > 100) {
            toast.error("Save up to 100 shelf counts at once.");
            return;
        }
        startTransition(async () => {
            const result = await batchAdjustStockAction({
                items: pendingStocktakeChanges,
            });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            toast.success(
                `Saved ${pendingStocktakeChanges.length} shelf count${pendingStocktakeChanges.length === 1 ? "" : "s"}`,
            );
            setStocktakeDrafts({});
            router.refresh();
        });
    }

    function confirmUndo(movementId: string) {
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

    function loadOlderMovements() {
        if (nextMovementOffset === null || isPending) return;
        startTransition(async () => {
            const result = await listInventoryMovementsPageAction({
                offset: nextMovementOffset,
                period: historyPeriod,
            });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            setMovements((previous) => {
                const seen = new Set(previous.map((movement) => movement.id));
                return [
                    ...previous,
                    ...result.data.items.filter(
                        (movement) => !seen.has(movement.id),
                    ),
                ];
            });
            setHasMoreMovements(result.data.hasMore);
            setNextMovementOffset(result.data.nextOffset);
        });
    }

    function changeHistoryPeriod(period: HistoryPeriod) {
        if (period === historyPeriod || isPending) return;
        setHistoryPeriod(period);
        startTransition(async () => {
            const result = await listInventoryMovementsPageAction({
                offset: 0,
                period,
            });
            if (!result.ok) {
                toast.error(getActionErrorMessage(result));
                return;
            }
            setMovements(result.data.items);
            setHasMoreMovements(result.data.hasMore);
            setNextMovementOffset(result.data.nextOffset);
        });
    }

    async function exportInventory(format: "xlsx" | "csv") {
        try {
            await exportTrackedInventory(filteredVariants, {
                format,
                canViewCosts,
            });
            toast.success(
                format === "xlsx"
                    ? "Stock list downloaded as an Excel workbook"
                    : "Stock list downloaded as a CSV file",
            );
        } catch (error) {
            console.error("Could not export inventory.", error);
            toast.error("Could not prepare the stock list download.");
        }
    }

    async function exportHistory(format: "xlsx" | "csv") {
        try {
            await exportInventoryMovements(filteredMovements, {
                format,
                canViewCosts,
            });
            toast.success(
                format === "xlsx"
                    ? "Stock history Excel workbook downloaded"
                    : "Stock history CSV downloaded",
            );
        } catch (error) {
            console.error("Could not export stock history.", error);
            toast.error("Could not generate the stock history export.");
        }
    }

    function renderMoney(value: number) {
        return hideValues ? "₦••••••" : formatNairaCompact(value);
    }

    function openAdjustment(variant: TrackedVariantRow) {
        setAdjustTarget({
            variantId: variant.variantId,
            productName: variant.productName,
            variantLabel: variant.variantLabel,
            isDefault: variant.isDefault,
            unit: variant.productUnit,
            stockQuantity: variant.stockQuantity,
            reservedQuantity: variant.reservedQuantity,
        });
    }

    return (
        <>
            <div className="no-print space-y-6 pb-20">
                <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                            Stock
                        </h1>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            See what is running low, count what is on your shelf, and check past changes.
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted/60"
                        >
                            <Printer className="h-3.5 w-3.5" />
                            Print stock list
                        </button>
                        <button
                            type="button"
                            onClick={() => void exportInventory("xlsx")}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted/60"
                        >
                            <Download className="h-3.5 w-3.5" />
                            Download stock (Excel)
                        </button>
                        <button
                            type="button"
                            onClick={() => void exportInventory("csv")}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-muted/60"
                        >
                            <FileText className="h-3.5 w-3.5" />
                            Download stock (CSV)
                        </button>
                        {canViewCosts && (
                            <button
                                type="button"
                                onClick={() => {
                                    setRestockTarget(null);
                                    setRestockOpen(true);
                                }}
                                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background hover:opacity-90"
                            >
                                <Truck className="h-3.5 w-3.5" />
                                Add stock
                            </button>
                        )}
                    </div>
                </header>

                {canViewCosts ? (
                    <section className="grid gap-3 lg:grid-cols-12">
                        <div className="flex flex-col justify-between rounded-2xl bg-[#18181B] px-5 py-4 text-[#FAF9F7] shadow-sm lg:col-span-5">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] font-medium text-zinc-400">
                                    What you paid for stock
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setHideValues((value) => !value)}
                                    aria-label={hideValues ? "Show stock values" : "Hide stock values"}
                                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/10 text-zinc-200 hover:bg-white/15"
                                >
                                    {hideValues ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                            </div>
                            <p className="money mt-1 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                                {renderMoney(summary.totalInventoryValueKobo ?? 0)}
                            </p>
                            <p className="mt-2.5 border-t border-white/10 pt-2.5 text-xs text-zinc-400">
                                Could sell for {renderMoney(totalRetailValueKobo)} · {totalUnitsOnShelf.toLocaleString("en-NG")} pieces on shelf
                            </p>
                        </div>
                        <div className="editorial-card grid grid-cols-3 divide-x divide-border overflow-hidden rounded-2xl border border-border bg-card lg:col-span-7">
                            <Metric label="Running low" value={summary.lowStockVariantsCount} />
                            <Metric label="Out of stock" value={summary.outOfStockVariantsCount} />
                            <Metric label="Purchase price missing" value={summary.missingCostVariantsCount ?? 0} />
                        </div>
                    </section>
                ) : (
                    <section className="editorial-card grid grid-cols-3 divide-x divide-border overflow-hidden rounded-2xl border border-border bg-card">
                        <Metric label="Items on shelf" value={totalUnitsOnShelf} />
                        <Metric label="Running low" value={summary.lowStockVariantsCount} />
                        <Metric label="Out of stock" value={summary.outOfStockVariantsCount} />
                    </section>
                )}

                <QuickTip>
                    “Available” means what you have on the shelf after setting
                    aside items for open orders. Count the items you can
                    physically see when checking your stock.
                </QuickTip>

                <section className="editorial-card space-y-3 rounded-2xl border border-border bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                        <div
                            className="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label="Stock views"
                        >
                            <TabButton
                                active={activeTab === "ALL_STOCK"}
                                onClick={() => setActiveTab("ALL_STOCK")}
                            >
                                <Package className="h-3.5 w-3.5" /> All stock
                            </TabButton>
                            <TabButton active={activeTab === "ATTENTION"} onClick={() => setActiveTab("ATTENTION")}>
                                <AlertTriangle className="h-3.5 w-3.5" /> Needs attention
                            </TabButton>
                            <TabButton active={activeTab === "STOCKTAKE"} onClick={() => setActiveTab("STOCKTAKE")}>
                                <ClipboardCheck className="h-3.5 w-3.5" /> Count stock
                            </TabButton>
                            <TabButton active={activeTab === "HISTORY"} onClick={() => setActiveTab("HISTORY")}>
                                <History className="h-3.5 w-3.5" /> Stock changes
                            </TabButton>
                        </div>
                        {activeTab === "STOCKTAKE" && (
                            <button
                                type="button"
                                disabled={isPending || pendingStocktakeChanges.length === 0}
                                onClick={saveStocktake}
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-foreground px-3 text-xs font-medium text-background disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <Save className="h-3.5 w-3.5" />
                                Save {pendingStocktakeChanges.length || ""} counts
                            </button>
                        )}
                    </div>
                    {(activeTab === "STOCKTAKE" || activeTab === "ALL_STOCK") && (
                        <p className="rounded-lg bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                            {activeTab === "STOCKTAKE"
                                ? "Count what is physically on your shelf. Saving updates your stock count; it does not record a sale or payment."
                                : "Your stock on hand, including items already set aside for open orders."}
                        </p>
                    )}
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <label className="relative min-w-0 flex-1">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <input
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder={activeTab === "HISTORY" ? "Search item, item code, or note..." : "Search items or item code..."}
                                className="h-9 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring/30"
                            />
                        </label>
                        {activeTab !== "HISTORY" && (
                            <select
                                value={categoryId}
                                onChange={(event) => setCategoryId(event.target.value)}
                                className="h-9 rounded-lg border border-input bg-card px-3 text-xs"
                            >
                                <option value="">All categories</option>
                                {categories.map((category) => (
                                    <option key={category.id} value={category.id}>{category.name}</option>
                                ))}
                            </select>
                        )}
                        {activeTab === "HISTORY" && (
                            <select
                                value={reasonFilter}
                                onChange={(event) => setReasonFilter(event.target.value as InventoryMovementReason | "ALL")}
                                className="h-9 rounded-lg border border-input bg-card px-3 text-xs"
                            >
                                <option value="ALL">All reasons</option>
                                {Object.entries(MOVEMENT_REASON_META).map(([reason, meta]) => (
                                    <option key={reason} value={reason}>{meta.label}</option>
                                ))}
                            </select>
                        )}
                    </div>
                    {activeTab === "HISTORY" && (
                        <div
                            className="flex flex-wrap gap-2"
                            aria-label="Filter stock history by date"
                        >
                            {(
                                [
                                    ["ALL", "All time"],
                                    ["7D", "7 days"],
                                    ["30D", "30 days"],
                                    ["90D", "90 days"],
                                ] as const
                            ).map(([period, label]) => (
                                <button
                                    key={period}
                                    type="button"
                                    aria-pressed={historyPeriod === period}
                                    disabled={isPending}
                                    onClick={() => changeHistoryPeriod(period)}
                                    className={`min-h-10 rounded-full px-3 text-xs font-medium transition-colors disabled:opacity-50 ${
                                        historyPeriod === period
                                            ? "bg-foreground text-background"
                                            : "bg-secondary text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                {activeTab === "ALL_STOCK" && (
                    <section className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                        {filteredVariants.length === 0 ? (
                            <EmptyState>
                                {trackedVariants.length === 0 ? (
                                    <span className="flex flex-col items-center gap-3">
                                        <span>
                                            No items are tracking stock yet. Add an item and turn on stock tracking to see it here.
                                        </span>
                                        <Link
                                            href="/products"
                                            className="inline-flex min-h-10 items-center rounded-lg bg-foreground px-4 font-medium text-background hover:opacity-90"
                                        >
                                            Go to my items
                                        </Link>
                                    </span>
                                ) : (
                                    "No stock items match your search or category."
                                )}
                            </EmptyState>
                        ) : (
                            <VariantTable
                                variants={filteredVariants}
                                canViewCosts={canViewCosts}
                                onAdjust={openAdjustment}
                                onRestock={(variant) => {
                                    setRestockTarget(toRestockable(variant));
                                    setRestockOpen(true);
                                }}
                                onCorrectCost={(variant) => setCostTarget({
                                    variantId: variant.variantId,
                                    productName: variant.productName,
                                    variantLabel: variant.variantLabel,
                                    isDefault: variant.isDefault,
                                    currentCostKobo: variant.costPriceKobo,
                                })}
                            />
                        )}
                    </section>
                )}

                {activeTab === "ATTENTION" && (
                    <section className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                        {attentionVariants.length === 0 ? (
                            <EmptyState>
                                <span className="flex flex-col items-center gap-3">
                                    <span>No tracked items need attention right now.</span>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab("ALL_STOCK")}
                                        className="inline-flex min-h-10 items-center rounded-lg border border-border px-4 font-medium text-foreground hover:bg-secondary"
                                    >
                                        View all stock
                                    </button>
                                </span>
                            </EmptyState>
                        ) : (
                            <VariantTable
                                variants={attentionVariants}
                                canViewCosts={canViewCosts}
                                onAdjust={openAdjustment}
                                onRestock={(variant) => {
                                    setRestockTarget(toRestockable(variant));
                                    setRestockOpen(true);
                                }}
                                onCorrectCost={(variant) => setCostTarget({
                                    variantId: variant.variantId,
                                    productName: variant.productName,
                                    variantLabel: variant.variantLabel,
                                    isDefault: variant.isDefault,
                                    currentCostKobo: variant.costPriceKobo,
                                })}
                            />
                        )}
                    </section>
                )}

                {activeTab === "STOCKTAKE" && (
                    <section className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                        {filteredVariants.length === 0 ? (
                            <EmptyState>No tracked items match your filters.</EmptyState>
                        ) : (
                            <>
                                <div className="space-y-3 p-3 md:hidden">
                                    {filteredVariants.map((variant) => {
                                        const draft = stocktakeDrafts[variant.variantId];
                                        const changed = Boolean(
                                            draft &&
                                                draft.actualCount !==
                                                    String(variant.stockQuantity),
                                        );
                                        return (
                                            <article
                                                key={variant.variantId}
                                                className="rounded-xl border border-border bg-card p-3"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <ItemLink variant={variant} />
                                                    <span className="shrink-0 text-xs text-muted-foreground">
                                                        Current:{" "}
                                                        <span className="money font-medium text-foreground">
                                                            {variant.stockQuantity}
                                                        </span>
                                                    </span>
                                                </div>
                                                <div className="mt-3 grid grid-cols-2 gap-3">
                                                    <label className="space-y-1 text-xs text-muted-foreground">
                                                        <span>Shelf count</span>
                                                        <QuantityInput
                                                            value={
                                                                draft?.actualCount ??
                                                                String(variant.stockQuantity)
                                                            }
                                                            onChange={(value) =>
                                                                updateDraft(variant, {
                                                                    actualCount: value,
                                                                })
                                                            }
                                                            aria-label={`Shelf count for ${variant.productName}`}
                                                            className="h-10 w-full rounded-md border border-input bg-card px-2 text-right text-sm"
                                                        />
                                                    </label>
                                                    <label className="space-y-1 text-xs text-muted-foreground">
                                                        <span>Reason</span>
                                                        <select
                                                            value={
                                                                draft?.reason ??
                                                                "MANUAL_ADJUSTMENT"
                                                            }
                                                            onChange={(event) =>
                                                                updateDraft(variant, {
                                                                    reason: event.target
                                                                        .value as StocktakeReason,
                                                                })
                                                            }
                                                            disabled={!changed}
                                                            aria-label={`Reason for ${variant.productName}`}
                                                            className="h-10 w-full rounded-md border border-input bg-card px-2 text-xs disabled:opacity-50"
                                                        >
                                                            {STOCKTAKE_REASONS.map(
                                                                (reason) => (
                                                                    <option
                                                                        key={reason}
                                                                        value={reason}
                                                                    >
                                                                        {
                                                                            MOVEMENT_REASON_META[
                                                                                reason
                                                                            ].label
                                                                        }
                                                                    </option>
                                                                ),
                                                            )}
                                                        </select>
                                                    </label>
                                                    <label className="col-span-2 space-y-1 text-xs text-muted-foreground">
                                                        <span>Note (optional)</span>
                                                        <input
                                                            value={draft?.note ?? ""}
                                                            onChange={(event) =>
                                                                updateDraft(variant, {
                                                                    note: event.target.value,
                                                                })
                                                            }
                                                            disabled={!changed}
                                                            placeholder="Add a note"
                                                            maxLength={300}
                                                            className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm disabled:opacity-50"
                                                        />
                                                    </label>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                                <div className="hidden overflow-x-auto md:block">
                                <table className="w-full min-w-[760px] text-left text-xs">
                                    <thead className="bg-muted/40 text-muted-foreground">
                                        <tr>
                                            <th className="px-4 py-3 font-medium">Item</th>
                                            <th className="px-4 py-3 text-right font-medium">Current</th>
                                            <th className="px-4 py-3 text-right font-medium">Shelf count</th>
                                            <th className="px-4 py-3 font-medium">Reason</th>
                                            <th className="px-4 py-3 font-medium">Note</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {filteredVariants.map((variant) => {
                                            const draft = stocktakeDrafts[variant.variantId];
                                            const changed = Boolean(draft && draft.actualCount !== String(variant.stockQuantity));
                                            return (
                                                <tr key={variant.variantId}>
                                                    <td className="px-4 py-3">
                                                        <ItemLink variant={variant} />
                                                    </td>
                                                    <td className="money px-4 py-3 text-right">{variant.stockQuantity}</td>
                                                    <td className="px-4 py-3 text-right">
                                                        <QuantityInput
                                                            value={draft?.actualCount ?? String(variant.stockQuantity)}
                                                            onChange={(value) => updateDraft(variant, { actualCount: value })}
                                                            aria-label={`Shelf count for ${variant.productName}`}
                                                            className="h-8 w-24 rounded-md border border-input bg-card px-2 text-right text-xs"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <select
                                                            value={draft?.reason ?? "MANUAL_ADJUSTMENT"}
                                                            onChange={(event) => updateDraft(variant, { reason: event.target.value as StocktakeReason })}
                                                            disabled={!changed}
                                                            aria-label={`Reason for ${variant.productName}`}
                                                            className="h-8 rounded-md border border-input bg-card px-2 text-xs disabled:opacity-50"
                                                        >
                                                            {STOCKTAKE_REASONS.map((reason) => (
                                                                <option key={reason} value={reason}>{MOVEMENT_REASON_META[reason].label}</option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <input
                                                            value={draft?.note ?? ""}
                                                            onChange={(event) => updateDraft(variant, { note: event.target.value })}
                                                            disabled={!changed}
                                                            placeholder="Optional note"
                                                            maxLength={300}
                                                            className="h-8 w-full rounded-md border border-input bg-card px-2 text-xs disabled:opacity-50"
                                                        />
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                                </div>
                            </>
                        )}
                        {pendingStocktakeChanges.length > 100 && (
                            <p className="px-4 py-3 text-xs text-destructive">
                                Save up to 100 shelf counts at once; reduce the number of changed rows.
                            </p>
                        )}
                    </section>
                )}

                {activeTab === "HISTORY" && (
                    <section className="editorial-card overflow-hidden rounded-2xl border border-border bg-card">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
                            <p className="text-xs text-muted-foreground">
                                {movements.length} movement{movements.length === 1 ? "" : "s"} loaded
                            </p>
                            <div className="flex gap-2">
                                <button type="button" onClick={() => void exportHistory("xlsx")} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-xs">
                                    <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                                </button>
                                <button type="button" onClick={() => void exportHistory("csv")} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-xs">
                                    <FileText className="h-3.5 w-3.5" /> CSV
                                </button>
                            </div>
                        </div>
                        {filteredMovements.length === 0 ? (
                            <EmptyState>No stock movements match your filter.</EmptyState>
                        ) : (
                            <div className="divide-y divide-border">
                                {filteredMovements.map((movement) => {
                                    const meta = MOVEMENT_REASON_META[movement.reason];
                                    return (
                                        <div key={movement.id} className="px-5 py-3.5">
                                            <div className="flex flex-wrap items-start justify-between gap-3">
                                                <div className="min-w-0 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className={`money rounded-md px-2 py-0.5 text-xs font-semibold ${movement.changeQty > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                                                            {movement.changeQty > 0 ? `+${movement.changeQty}` : movement.changeQty}
                                                        </span>
                                                        <Link href={`/products/${movement.productId}`} className="text-xs font-semibold text-foreground hover:underline">
                                                            {movement.productName}{!movement.isDefaultVariant ? ` — ${movement.variantLabel}` : ""}
                                                        </Link>
                                                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{meta.label}</span>
                                                        {movement.isReversed && <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] text-muted-foreground">Reversed</span>}
                                                    </div>
                                                    {movement.note && <p className="text-xs text-muted-foreground">{movement.note}</p>}
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {new Date(movement.createdAt).toLocaleString("en-NG")} · Balance after: <span className="money font-medium text-foreground">{movement.balanceAfter}</span>
                                                        {canViewCosts && movement.unitCostKobo !== null && <> · Unit cost: <span className="money font-medium text-foreground">{formatNairaCompact(movement.unitCostKobo)}</span></>}
                                                    </p>
                                                </div>
                                                {movement.canUndo && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setUndoMovementId(movement.id);
                                                            setUndoNote("");
                                                        }}
                                                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 text-xs"
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5" /> Undo restock
                                                    </button>
                                                )}
                                            </div>
                                            {undoMovementId === movement.id && (
                                                <div className="mt-3 flex flex-wrap gap-2">
                                                    <input
                                                        value={undoNote}
                                                        onChange={(event) => setUndoNote(event.target.value)}
                                                        placeholder="Reason for reversal (required)"
                                                        maxLength={500}
                                                        className="h-8 min-w-56 flex-1 rounded-lg border border-input bg-card px-2.5 text-xs"
                                                    />
                                                    <button type="button" disabled={isPending} onClick={() => confirmUndo(movement.id)} className="h-8 cursor-pointer rounded-lg bg-destructive px-3 text-xs font-medium text-white disabled:opacity-50">
                                                        Confirm undo
                                                    </button>
                                                    <button type="button" onClick={() => setUndoMovementId(null)} className="h-8 cursor-pointer rounded-lg border border-border px-3 text-xs">
                                                        Cancel
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        {hasMoreMovements && (
                            <div className="border-t border-border px-5 py-3 text-center">
                                <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={loadOlderMovements}
                                    className="h-8 cursor-pointer rounded-lg border border-border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    Load older movements
                                </button>
                            </div>
                        )}
                    </section>
                )}
            </div>

            <InventoryPrintSheet businessName={businessName} items={filteredVariants} />

            {canViewCosts && (
                <>
                    <RestockSheet
                        open={restockOpen}
                        onClose={() => setRestockOpen(false)}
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
        </>
    );
}

function Metric({ label, value }: { label: string; value: number }) {
    return (
        <div className="flex flex-col justify-between px-4 py-4">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <p className="money mt-2 text-2xl font-semibold text-foreground">{value.toLocaleString("en-NG")}</p>
        </div>
    );
}

function TabButton({
    active,
    onClick,
    children,
}: {
    active: boolean;
    onClick: () => void;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            aria-pressed={active}
            onClick={onClick}
            className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${active ? "bg-foreground text-background" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
        >
            {children}
        </button>
    );
}

function EmptyState({ children }: { children: React.ReactNode }) {
    return <div className="px-6 py-12 text-center text-xs text-muted-foreground">{children}</div>;
}

function ItemLink({ variant }: { variant: TrackedVariantRow }) {
    return (
        <div>
            <Link href={`/products/${variant.productId}`} className="font-semibold text-foreground hover:underline">
                {variant.productName}{!variant.isDefault ? ` — ${variant.variantLabel}` : ""}
            </Link>
            {variant.sku && <p className="mt-0.5 text-[11px] text-muted-foreground">Item code {variant.sku}</p>}
        </div>
    );
}

function VariantTable({
    variants,
    canViewCosts,
    onAdjust,
    onRestock,
    onCorrectCost,
}: {
    variants: TrackedVariantRow[];
    canViewCosts: boolean;
    onAdjust: (variant: TrackedVariantRow) => void;
    onRestock: (variant: TrackedVariantRow) => void;
    onCorrectCost: (variant: TrackedVariantRow) => void;
}) {
    return (
        <>
        <div className="space-y-3 p-3 md:hidden">
            {variants.map((variant) => (
                <article
                    key={variant.variantId}
                    className="rounded-xl border border-border bg-card p-3"
                >
                    <div className="flex items-start justify-between gap-3">
                        <ItemLink variant={variant} />
                        <span className="money shrink-0 text-sm font-semibold text-foreground">
                            {variant.stockQuantity} {variant.productUnit || "in stock"}
                        </span>
                    </div>
                    <div className="mt-3">
                        <StockHealthBar
                            availableQuantity={variant.availableQuantity}
                            reservedQuantity={variant.reservedQuantity}
                            lowStockThreshold={variant.lowStockThreshold}
                            unit={variant.productUnit}
                            trackStock
                            compact
                        />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                        <div>
                            <p className="text-muted-foreground">Selling price</p>
                            <p className="money mt-0.5 font-medium text-foreground">
                                {formatNairaCompact(variant.sellingPriceKobo)}
                            </p>
                        </div>
                        {canViewCosts && (
                            <div>
                                <p className="text-muted-foreground">Average cost</p>
                                <p className="money mt-0.5 font-medium text-foreground">
                                    {variant.costPriceKobo === null
                                        ? "Not set"
                                        : formatNairaCompact(variant.costPriceKobo)}
                                </p>
                            </div>
                        )}
                    </div>
                    <div className="mt-3 flex gap-2">
                        <button
                            type="button"
                            onClick={() => onAdjust(variant)}
                            className="min-h-10 flex-1 cursor-pointer rounded-lg border border-border px-3 text-xs font-medium"
                        >
                            Fix count
                        </button>
                        {canViewCosts && (
                            <button
                                type="button"
                                onClick={() => onRestock(variant)}
                                className="min-h-10 flex-1 cursor-pointer rounded-lg bg-foreground px-3 text-xs font-medium text-background"
                            >
                                Add stock
                            </button>
                        )}
                        {canViewCosts && variant.costPriceKobo === null && (
                            <button
                                type="button"
                                onClick={() => onCorrectCost(variant)}
                                className="min-h-10 flex-1 cursor-pointer rounded-lg border border-border px-3 text-xs font-medium"
                            >
                                Add cost
                            </button>
                        )}
                    </div>
                </article>
            ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                        <th className="px-4 py-3 font-medium">Item</th>
                        <th className="px-4 py-3 font-medium">Stock health</th>
                        <th className="px-4 py-3 text-right font-medium">Price</th>
                        {canViewCosts && <th className="px-4 py-3 text-right font-medium">Average cost</th>}
                        <th className="px-4 py-3 text-right font-medium">Actions</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {variants.map((variant) => (
                        <tr key={variant.variantId}>
                            <td className="px-4 py-3"><ItemLink variant={variant} /></td>
                            <td className="px-4 py-3">
                                <StockHealthBar
                                    availableQuantity={variant.availableQuantity}
                                    reservedQuantity={variant.reservedQuantity}
                                    lowStockThreshold={variant.lowStockThreshold}
                                    unit={variant.productUnit}
                                    trackStock
                                    compact
                                />
                            </td>
                            <td className="money px-4 py-3 text-right">{formatNairaCompact(variant.sellingPriceKobo)}</td>
                            {canViewCosts && (
                                <td className="money px-4 py-3 text-right">
                                    {variant.costPriceKobo === null ? (
                                        <button type="button" onClick={() => onCorrectCost(variant)} className="cursor-pointer text-accent-foreground hover:underline">Add cost</button>
                                    ) : formatNairaCompact(variant.costPriceKobo)}
                                </td>
                            )}
                            <td className="px-4 py-3 text-right">
                                <div className="inline-flex gap-1.5">
                                    <button type="button" onClick={() => onAdjust(variant)} className="h-8 cursor-pointer rounded-lg border border-border px-2.5 text-xs">Fix count</button>
                                    {canViewCosts && <button type="button" onClick={() => onRestock(variant)} className="h-8 cursor-pointer rounded-lg border border-border px-2.5 text-xs">Add stock</button>}
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
        </>
    );
}

function toRestockable(
    variant: TrackedVariantRow,
): RestockableVariantOption {
    return {
        variantId: variant.variantId,
        productId: variant.productId,
        productName: variant.productName,
        variantLabel: variant.variantLabel,
        isDefault: variant.isDefault,
        unit: variant.productUnit,
        stockQuantity: variant.stockQuantity,
        costPriceKobo: variant.costPriceKobo,
    };
}
