"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
    BarChart3,
    Bike,
    Check,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock,
    Copy,
    Download,
    Package,
    Plus,
    RotateCcw,
    Search,
    ShoppingBag,
    Sparkles,
    Wallet,
    X,
} from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import {
    batchUpdateFulfillmentStatusAction,
    updateFulfillmentStatusAction,
} from "../actions";
import type { FulfillmentStatus, PaymentStatus } from "../constants";
import { downloadOrdersCsv } from "../lib/export";
import type {
    getOrderFormOptions,
    getOrderInsights,
    getRecentRiders,
    listOrders,
    OrderSortOption,
} from "../queries";
import {
    AssignDispatchSheet,
    type DispatchOrderTarget,
} from "./assign-dispatch-sheet";
import { NewOrderSheet } from "./new-order-sheet";
import { FulfillmentBadge, PaymentBadge } from "./order-status-badges";
import { OrdersInsightsPanel } from "./orders-insights-panel";
import {
    RecordPaymentSheet,
    type PaymentOrderTarget,
} from "./record-payment-sheet";
import type { listPendingPaymentClaims } from "../storefront-queries";

export type PendingPaymentClaim = Awaited<ReturnType<typeof listPendingPaymentClaims>>[number];
export type OrdersListData = Awaited<ReturnType<typeof listOrders>>;
export type OrderFormOptionsData = Awaited<
    ReturnType<typeof getOrderFormOptions>
>;
export type RecentRidersData = Awaited<ReturnType<typeof getRecentRiders>>;
export type InsightsResult = Awaited<ReturnType<typeof getOrderInsights>>;

export type DateRangePreset = "today" | "7d" | "30d" | "all" | "custom";

const DATE_RANGE_LABELS: Record<DateRangePreset, string> = {
    today: "Today",
    "7d": "Last 7 days",
    "30d": "Last 30 days",
    all: "All time",
    custom: "Custom dates",
};

const SORT_LABELS: Record<OrderSortOption, string> = {
    newest: "Newest first",
    oldest: "Oldest first",
    highest_total: "Highest total",
    lowest_total: "Lowest total",
    highest_balance: "Highest balance owed",
    lowest_balance: "Lowest balance owed",
    customer_az: "Customer name A–Z",
    customer_za: "Customer name Z–A",
};

type OrdersWorkspaceProps = {
    vendor: {
        id: string;
        businessName: string;
        slug: string;
        businessAddress: string | null;
        receiptFooterNote: string | null;
        fulfillmentModes: string[];
    };
    role: "OWNER" | "STAFF" | "ACCOUNTANT";
    listData: OrdersListData;
    formOptions: OrderFormOptionsData;
    recentRiders: RecentRidersData;
    insights: InsightsResult;
    pendingClaims?: PendingPaymentClaim[];
    activeFilters: {
        search: string;
        fulfillment: FulfillmentStatus | "ALL";
        payment: PaymentStatus | "ALL";
        range: DateRangePreset;
        sort: OrderSortOption;
        from: string;
        to: string;
        page: number;
    };
};

function formatOrderDate(date: Date | string) {
    return new Intl.DateTimeFormat("en-NG", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Africa/Lagos",
    }).format(new Date(date));
}

function OrdersSearchForm({
    initialValue,
    onSearch,
}: {
    initialValue: string;
    onSearch: (value: string) => void;
}) {
    const [searchDraft, setSearchDraft] = useState(initialValue);

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                onSearch(searchDraft.trim());
            }}
            className="relative flex-1 sm:max-w-sm"
        >
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input
                type="text"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                aria-label="Search orders"
                placeholder="Search order code, customer, phone, or item..."
                className="min-h-11 w-full rounded-lg border border-input bg-card py-2 pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
            />
            {searchDraft && (
                <button
                    type="button"
                    onClick={() => {
                        setSearchDraft("");
                        onSearch("");
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-3 text-muted-foreground hover:text-foreground"
                >
                    <X className="h-4 w-4" />
                </button>
            )}
        </form>
    );
}

function CustomDateRangeFilter({
    from,
    to,
    onApply,
}: {
    from: string;
    to: string;
    onApply: (from: string, to: string) => void;
}) {
    const [fromDraft, setFromDraft] = useState(from);
    const [toDraft, setToDraft] = useState(to);

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                if (fromDraft && toDraft && fromDraft > toDraft) {
                    toast.error("Start date must be on or before end date.");
                    return;
                }
                onApply(fromDraft, toDraft);
            }}
            className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-card p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                From
                <input
                    type="date"
                    value={fromDraft}
                    max={toDraft || undefined}
                    onChange={(event) => setFromDraft(event.target.value)}
                    className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
            </label>
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                To
                <input
                    type="date"
                    value={toDraft}
                    min={fromDraft || undefined}
                    onChange={(event) => setToDraft(event.target.value)}
                    className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
            </label>
            <button
                type="submit"
                className="min-h-11 rounded-lg bg-foreground px-4 py-2 text-sm font-semibold text-background hover:opacity-90"
            >
                Apply dates
            </button>
        </form>
    );
}

export function OrdersWorkspace({
    vendor,
    role,
    listData,
    formOptions,
    recentRiders,
    insights,
    pendingClaims = [],
    activeFilters,
}: OrdersWorkspaceProps) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const canMutate = role === "OWNER" || role === "STAFF";
    const canViewFinancials = role === "OWNER" || role === "ACCOUNTANT";

    const [newOrderOpen, setNewOrderOpen] = useState(
        searchParams.get("new") === "1",
    );

    const [activeTab, setActiveTab] = useState<"orders" | "insights">(
        searchParams.get("tab") === "insights" && canViewFinancials
            ? "insights"
            : "orders",
    );
    const [customRangeOpen, setCustomRangeOpen] = useState(
        activeFilters.range === "custom",
    );

    const [dispatchTarget, setDispatchTarget] =
        useState<DispatchOrderTarget | null>(null);
    const [paymentTarget, setPaymentTarget] =
        useState<PaymentOrderTarget | null>(null);

    // Batch selection & batch rider sheet
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [batchBusy, setBatchBusy] = useState(false);
    const [batchRiderOpen, setBatchRiderOpen] = useState(false);
    const [batchRiderName, setBatchRiderName] = useState("");
    const [batchRiderPhone, setBatchRiderPhone] = useState("");
    const [batchRiderEta, setBatchRiderEta] = useState("");

    // 48-hour catch-up dismissal
    const [catchupDismissed, setCatchupDismissed] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);

    // Clear stale selections when list refreshes
    const selectableOrderIds = useMemo(
        () =>
            listData.orders
                .filter(
                    (o) =>
                        o.fulfillmentStatus === "UNFULFILLED" ||
                        o.fulfillmentStatus === "DISPATCHED",
                )
                .map((o) => o.id),
        [listData.orders],
    );

    useEffect(() => {
        const selectableSet = new Set(selectableOrderIds);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelectedIds((prev) => prev.filter((id) => selectableSet.has(id)));
    }, [selectableOrderIds]);

    function toggleSelectAll() {
        if (
            selectableOrderIds.length > 0 &&
            selectedIds.length === selectableOrderIds.length
        ) {
            setSelectedIds([]);
        } else {
            setSelectedIds(selectableOrderIds);
        }
    }

    const allSelected =
        selectableOrderIds.length > 0 &&
        selectedIds.length === selectableOrderIds.length;


    useEffect(() => {
        const updateTime = () => setCurrentTime(Date.now());
        updateTime();
        const interval = window.setInterval(updateTime, 60_000);
        return () => window.clearInterval(interval);
    }, []);

    // Stale DISPATCHED orders (> 48h) for gentle catch-up prompt
    const staleDispatchedIds = useMemo(() => {
        const cutoff = currentTime - 48 * 60 * 60 * 1000;
        return listData.orders
            .filter(
                (o) =>
                    o.fulfillmentStatus === "DISPATCHED" &&
                    new Date(o.updatedAt).getTime() < cutoff,
            )
            .map((o) => o.id);
    }, [currentTime, listData.orders]);

    function updateQueryParams(
        updates: Record<string, string | null | undefined>,
    ) {
        const params = new URLSearchParams(searchParams.toString());
        params.delete("new");
        if (!Object.hasOwn(updates, "page")) params.delete("page");
        for (const [key, value] of Object.entries(updates)) {
            if (!value || value === "ALL") {
                params.delete(key);
            } else {
                params.set(key, value);
            }
        }
        const qs = params.toString();
        router.push(qs ? `${pathname}?${qs}` : pathname);
    }

    function clearFilters() {
        updateQueryParams({
            q: null,
            fulfillment: null,
            payment: null,
            range: null,
            from: null,
            to: null,
            sort: null,
            page: null,
        });
    }

    function toggleSelectOrder(id: string) {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
        );
    }

    async function handleQuickDeliver(orderId: string, orderCode: string) {
        const res = await updateFulfillmentStatusAction({
            orderId,
            fulfillmentStatus: "COMPLETED",
        });
        if (!res.ok) {
            toast.error(res.error);
            return;
        }
        toast.success(`${orderCode} marked Delivered`);
        router.refresh();
    }

    async function handleBatchStatus(
        targetIds: string[],
        status: "DISPATCHED" | "COMPLETED",
        rider?: { name?: string; phone?: string; eta?: string },
    ) {
        if (targetIds.length === 0 || batchBusy) return;
        setBatchBusy(true);
        const res = await batchUpdateFulfillmentStatusAction({
            orderIds: targetIds,
            fulfillmentStatus: status,
            riderName: rider?.name?.trim() || null,
            riderPhone: rider?.phone?.trim() || null,
            estimatedDeliveryNote: rider?.eta?.trim() || null,
        });
        setBatchBusy(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        toast.success(
            status === "DISPATCHED"
                ? `${res.data.updatedCount} order(s) marked With Rider`
                : `${res.data.updatedCount} order(s) marked Delivered`,
        );
        setSelectedIds([]);
        setBatchRiderOpen(false);
        setBatchRiderName("");
        setBatchRiderPhone("");
        setBatchRiderEta("");
        router.refresh();
    }

    const isTrulyEmpty =
        listData.summary.totalOrders === 0 &&
        !activeFilters.search &&
        activeFilters.fulfillment === "ALL" &&
        activeFilters.payment === "ALL";
    const pageCount = Math.max(
        1,
        Math.ceil(listData.filteredCount / listData.pageSize),
    );
    const hasActiveFilters =
        Boolean(activeFilters.search) ||
        activeFilters.fulfillment !== "ALL" ||
        activeFilters.payment !== "ALL" ||
        activeFilters.range !== "30d" ||
        activeFilters.sort !== "newest";
    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        Orders
                    </h1>
                    <p className="text-xs text-muted-foreground sm:text-sm">
                        Track orders, dispatch riders, and collect balances without chasing chats.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {listData.orders.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                downloadOrdersCsv(listData.orders);
                                toast.success("Current page exported to CSV");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                        >
                            <Download className="h-3.5 w-3.5" />
                            Export page CSV
                        </button>
                    )}

                    {canMutate && (
                        <button
                            type="button"
                            onClick={() => setNewOrderOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background transition-opacity hover:opacity-90 sm:text-sm"
                        >
                            <Plus className="h-4 w-4" />
                            New Order
                        </button>
                    )}
                </div>
            </div>

            {/* 4 Clickable Pulse Cards */}
            <div
                className={cn(
                    "grid grid-cols-2 gap-3",
                    canViewFinancials ? "lg:grid-cols-4" : "lg:grid-cols-2",
                )}
            >
                <button
                    type="button"
                    onClick={() => {
                        setActiveTab("orders");
                        updateQueryParams({
                            fulfillment:
                                activeFilters.fulfillment === "UNFULFILLED"
                                    ? null
                                    : "UNFULFILLED",
                            payment: null,
                        });
                    }}
                    className={cn(
                        "rounded-xl border p-3.5 text-left transition-colors sm:p-4",
                        activeFilters.fulfillment === "UNFULFILLED"
                            ? "border-amber-400 bg-amber-50/70"
                            : "border-border bg-card hover:bg-muted/40",
                    )}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">To pack</span>
                        <Package className="h-4 w-4 text-amber-600" />
                    </div>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                        {listData.summary.unfulfilledCount}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                        Waiting to send out
                    </p>
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setActiveTab("orders");
                        updateQueryParams({
                            fulfillment:
                                activeFilters.fulfillment === "DISPATCHED"
                                    ? null
                                    : "DISPATCHED",
                            payment: null,
                        });
                    }}
                    className={cn(
                        "rounded-xl border p-3.5 text-left transition-colors sm:p-4",
                        activeFilters.fulfillment === "DISPATCHED"
                            ? "border-sky-400 bg-sky-50/70"
                            : "border-border bg-card hover:bg-muted/40",
                    )}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">With rider</span>
                        <Bike className="h-4 w-4 text-sky-600" />
                    </div>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                        {listData.summary.dispatchedCount}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                        Currently on the way
                    </p>
                </button>

                {canViewFinancials && (
                    <>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveTab("orders");
                                updateQueryParams({
                                    payment:
                                        activeFilters.payment === "PART_PAID" ? "UNPAID" : "PART_PAID",
                                    fulfillment: null,
                                    sort: "highest_balance",
                                });
                            }}
                            className={cn(
                                "rounded-xl border p-3.5 text-left transition-colors sm:p-4",
                                activeFilters.payment === "UNPAID" ||
                                    activeFilters.payment === "PART_PAID"
                                    ? "border-rose-300 bg-rose-50/60"
                                    : "border-border bg-card hover:bg-muted/40",
                            )}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs text-muted-foreground">
                                    Balance owed
                                </span>
                                <Wallet className="h-4 w-4 text-rose-600" />
                            </div>
                            <p className="money mt-1 text-lg font-semibold text-foreground sm:text-xl">
                                {formatNaira(listData.summary.outstandingKobo ?? 0)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                {listData.summary.unpaidOrPartPaidCount} unpaid / part-paid
                            </p>
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab("insights")}
                            className={cn(
                                "rounded-xl border p-3.5 text-left transition-colors sm:p-4",
                                activeTab === "insights"
                                    ? "border-foreground bg-secondary/70"
                                    : "border-border bg-card hover:bg-muted/40",
                            )}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-xs text-muted-foreground">
                                    Total sales
                                </span>
                                <BarChart3 className="h-4 w-4 text-emerald-600" />
                            </div>
                            <p className="money mt-1 text-lg font-semibold text-foreground sm:text-xl">
                                {formatNaira(listData.summary.totalSalesKobo ?? 0)}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                Tap to view sales chart
                            </p>
                        </button>
                    </>
                )}
            </div>


            {/* Pending Storefront Payment Claims Banner */}
            {canMutate && pendingClaims.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                    <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold">
                            {pendingClaims.length} customer
                            {pendingClaims.length === 1 ? "" : "s"} uploaded payment proof —
                            verify your bank alert
                        </p>
                    </div>
                    <div className="space-y-2">
                        {pendingClaims.map((claim) => {
                            const balanceDueKobo = Math.max(
                                0,
                                claim.totalKobo - claim.amountPaidKobo,
                            );
                            return (
                                <div
                                    key={claim.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-card px-3 py-2.5"
                                >
                                    <div className="min-w-0">
                                        <Link
                                            href={`/orders/${claim.id}`}
                                            className="font-semibold text-foreground hover:underline"
                                        >
                                            {claim.orderCode} · {claim.customerName}
                                        </Link>
                                        <p className="text-[11px] text-muted-foreground">
                                            Balance:{" "}
                                            <span className="money font-medium text-foreground">
                                                {formatNaira(balanceDueKobo)}
                                            </span>
                                            {claim.paymentClaimedSenderName &&
                                                ` · From: ${claim.paymentClaimedSenderName}`}
                                            {claim.paymentClaimedBank &&
                                                ` (${claim.paymentClaimedBank})`}
                                        </p>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {claim.paymentProofUrl && (
                                            <a
                                                href={claim.paymentProofUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="rounded-lg border border-border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-secondary"
                                            >
                                                View receipt
                                            </a>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPaymentTarget({
                                                    id: claim.id,
                                                    orderCode: claim.orderCode,
                                                    customerName: claim.customerName,
                                                    totalKobo: claim.totalKobo,
                                                    amountPaidKobo: claim.amountPaidKobo,
                                                    balanceDueKobo,
                                                })
                                            }
                                            className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                                        >
                                            Confirm Payment
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Gentle 48-hour Catch-up Prompt */}
            {canMutate && !catchupDismissed && staleDispatchedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-950">
                    <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 shrink-0 text-sky-600" />
                        <span>
                            <strong>{staleDispatchedIds.length}</strong> order
                            {staleDispatchedIds.length === 1 ? "" : "s"} sent with a rider over
                            2 days ago — were they delivered?
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={batchBusy}
                            onClick={() =>
                                handleBatchStatus(staleDispatchedIds, "COMPLETED")
                            }
                            className="rounded-lg bg-sky-700 px-3 py-1.5 font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                        >
                            Yes, mark all delivered
                        </button>
                        <button
                            type="button"
                            onClick={() => setCatchupDismissed(true)}
                            aria-label="Dismiss reminder"
                            className="rounded-lg p-1 text-sky-700 hover:bg-sky-100"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>
            )}

            {/* Tab Switch + Date Range */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                    <button
                        type="button"
                        onClick={() => setActiveTab("orders")}
                        className={cn(
                            "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                            activeTab === "orders"
                                ? "bg-card text-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground",
                        )}
                    >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        Orders
                    </button>
                    {canViewFinancials && insights && (
                        <button
                            type="button"
                            onClick={() => setActiveTab("insights")}
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                                activeTab === "insights"
                                    ? "bg-card text-foreground shadow-xs"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            <BarChart3 className="h-3.5 w-3.5" />
                            Insights
                        </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    {(["today", "7d", "30d", "all"] as const).map((preset) => (
                        <button
                            key={preset}
                            type="button"
                            onClick={() => {
                                setCustomRangeOpen(false);
                                updateQueryParams({
                                    range: preset === "30d" ? null : preset,
                                    from: null,
                                    to: null,
                                });
                            }}
                            className={cn(
                                "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                                !customRangeOpen && activeFilters.range === preset
                                    ? "bg-foreground text-background"
                                    : "bg-secondary/70 text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {DATE_RANGE_LABELS[preset]}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => setCustomRangeOpen((prev) => !prev)}
                        className={cn(
                            "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                            customRangeOpen || activeFilters.range === "custom"
                                ? "bg-foreground text-background"
                                : "bg-secondary/70 text-muted-foreground hover:text-foreground",
                        )}
                    >
                        {DATE_RANGE_LABELS.custom}
                    </button>
                </div>
            </div>


            {(customRangeOpen || activeFilters.range === "custom") && (
                <CustomDateRangeFilter
                    key={`${activeFilters.from}-${activeFilters.to}`}
                    from={activeFilters.from}
                    to={activeFilters.to}
                    onApply={(from, to) => {
                        if (!from && !to) {
                            toast.error("Pick at least a start or end date.");
                            return;
                        }
                        updateQueryParams({
                            range: "custom",
                            from: from || null,
                            to: to || null,
                        });
                    }}
                />
            )}

            {/* Main Tab Body */}
            {activeTab === "insights" && insights ? (
                <OrdersInsightsPanel
                    insights={insights}
                    periodLabel={DATE_RANGE_LABELS[activeFilters.range]}
                />
            ) : isTrulyEmpty ? (
                /* Welcoming First-Time Empty State */
                <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-foreground">
                        <ShoppingBag className="h-6 w-6" />
                    </div>
                    <h2 className="mt-4 text-base font-semibold text-foreground">
                        Ready for your first order
                    </h2>
                    <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground sm:text-sm">
                        Paste a customer’s WhatsApp chat to log an order in 3 seconds, or share
                        your storefront link on WhatsApp Status.
                    </p>
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                        {canMutate && (
                            <button
                                type="button"
                                onClick={() => setNewOrderOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-4 py-2.5 text-xs font-semibold text-background hover:opacity-90 sm:text-sm"
                            >
                                <Sparkles className="h-4 w-4" />
                                Paste WhatsApp Order
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={async () => {
                                const url = `${window.location.origin}/${vendor.slug}`;
                                await navigator.clipboard.writeText(url);
                                toast.success("Storefront link copied!");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground hover:bg-secondary sm:text-sm"
                        >
                            <Copy className="h-4 w-4" />
                            Copy storefront link
                        </button>
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    {/* Search, filters and sorting */}
                    {/* Search, Sort & Clear */}
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <OrdersSearchForm
                            key={activeFilters.search}
                            initialValue={activeFilters.search}
                            onSearch={(value) =>
                                updateQueryParams({ q: value || null })
                            }
                        />

                        <div className="flex items-center gap-2">
                            {hasActiveFilters && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCustomRangeOpen(false);
                                        clearFilters();
                                    }}
                                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    Reset
                                </button>
                            )}
                            <select
                                value={activeFilters.sort}
                                onChange={(e) =>
                                    updateQueryParams({
                                        sort: e.target.value === "newest" ? null : e.target.value,
                                    })
                                }
                                aria-label="Sort orders"
                                className="min-h-11 flex-1 rounded-lg border border-input bg-card px-3 py-2 text-sm font-medium text-foreground sm:flex-none"
                            >
                                {(Object.keys(SORT_LABELS) as OrderSortOption[]).map((key) => (
                                    <option key={key} value={key}>
                                        {SORT_LABELS[key]}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>


                    <div className="flex flex-wrap items-center gap-1.5">
                        {(
                            [
                                { label: "All", fulfillment: null, payment: null },
                                { label: "To pack", fulfillment: "UNFULFILLED", payment: null },
                                { label: "With rider", fulfillment: "DISPATCHED", payment: null },
                                { label: "Unpaid", fulfillment: null, payment: "UNPAID" },
                                { label: "Part-paid", fulfillment: null, payment: "PART_PAID" },
                                { label: "Delivered", fulfillment: "COMPLETED", payment: null },
                                { label: "Cancelled", fulfillment: "CANCELLED", payment: null },
                            ] as const
                        ).map((pill) => {
                            const isActive =
                                (pill.fulfillment ?? "ALL") === activeFilters.fulfillment &&
                                (pill.payment ?? "ALL") === activeFilters.payment;
                            return (
                                <button
                                    key={pill.label}
                                    type="button"
                                    onClick={() =>
                                        updateQueryParams({
                                            fulfillment: pill.fulfillment,
                                            payment: pill.payment,
                                        })
                                    }
                                    className={cn(
                                        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                        isActive
                                            ? "border-foreground bg-foreground text-background"
                                            : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground",
                                    )}
                                >
                                    {pill.label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Batch Action Bar */}
                    {canMutate && selectedIds.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-foreground/20 bg-foreground px-4 py-2.5 text-xs text-background">
                            <div className="flex items-center gap-2">
                                <span className="font-semibold">
                                    {selectedIds.length} selected
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedIds([])}
                                    className="text-background/70 underline hover:text-background"
                                >
                                    Clear
                                </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    disabled={batchBusy}
                                    onClick={() => setBatchRiderOpen(true)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-background/15 px-3 py-1.5 font-medium text-background hover:bg-background/25 disabled:opacity-50"
                                >
                                    <Bike className="h-3.5 w-3.5" />
                                    Send with Rider
                                </button>
                                <button
                                    type="button"
                                    disabled={batchBusy}
                                    onClick={() => handleBatchStatus(selectedIds, "COMPLETED")}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-background px-3 py-1.5 font-semibold text-foreground hover:opacity-90 disabled:opacity-50"
                                >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Mark Delivered
                                </button>
                            </div>
                        </div>
                    )}

                    {/* No results for current filter */}
                    {listData.orders.length === 0 ? (
                        <div className="rounded-xl border border-border bg-card py-10 text-center">
                            <p className="text-sm font-medium text-foreground">
                                No orders match these filters
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    updateQueryParams({
                                        q: null,
                                        fulfillment: null,
                                        payment: null,
                                        range: "all",
                                        from: null,
                                        to: null,
                                    });
                                }}
                                className="mt-2 text-xs font-medium text-foreground underline"
                            >
                                Show all orders
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* Mobile Cards */}
                            <div className="space-y-2.5 md:hidden">
                                {listData.orders.map((order) => {
                                    const selected = selectedIds.includes(order.id);
                                    const canPay =
                                        canMutate &&
                                        (order.fulfillmentStatus === "UNFULFILLED" ||
                                            order.fulfillmentStatus === "DISPATCHED") &&
                                        order.balanceDueKobo > 0;
                                    return (
                                        <div
                                            key={order.id}
                                            className={cn(
                                                "rounded-xl border bg-card p-3.5 transition-colors",
                                                selected ? "border-foreground" : "border-border",
                                            )}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex items-start gap-2.5 min-w-0">
                                                    {canMutate &&
                                                        (order.fulfillmentStatus === "UNFULFILLED" ||
                                                            order.fulfillmentStatus === "DISPATCHED") && (
                                                            <input
                                                                type="checkbox"
                                                                checked={selected}
                                                                onChange={() => toggleSelectOrder(order.id)}
                                                                aria-label={`Select ${order.orderCode}`}
                                                                className="mt-1 h-4 w-4 rounded border-input"
                                                            />
                                                        )}
                                                    <div className="min-w-0">
                                                        <Link
                                                            href={`/orders/${order.id}`}
                                                            className="flex items-center gap-1.5 text-sm font-semibold text-foreground hover:underline"
                                                        >
                                                            <span>{order.orderCode}</span>
                                                            <span className="font-normal text-muted-foreground">
                                                                · {order.customerName}
                                                            </span>
                                                        </Link>
                                                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                                            {order.itemsPreview || `${order.itemCount} item(s)`}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="text-right shrink-0">
                                                    <p className="money text-sm font-semibold text-foreground">
                                                        {formatNaira(order.totalKobo)}
                                                    </p>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {formatOrderDate(order.orderedAt)}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <FulfillmentBadge status={order.fulfillmentStatus} />
                                                    <PaymentBadge status={order.paymentStatus} />
                                                    {order.balanceDueKobo > 0 &&
                                                        (order.fulfillmentStatus === "UNFULFILLED" ||
                                                            order.fulfillmentStatus === "DISPATCHED") && (
                                                            <span className="money text-[11px] font-medium text-rose-700">
                                                                Owes {formatNaira(order.balanceDueKobo)}
                                                            </span>
                                                        )}
                                                </div>

                                                <div className="flex items-center gap-1.5">
                                                    {canPay && (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setPaymentTarget({
                                                                    id: order.id,
                                                                    orderCode: order.orderCode,
                                                                    customerName: order.customerName,
                                                                    totalKobo: order.totalKobo,
                                                                    amountPaidKobo: order.amountPaidKobo,
                                                                    balanceDueKobo: order.balanceDueKobo,
                                                                })
                                                            }
                                                            className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                                                        >
                                                            Record pay
                                                        </button>
                                                    )}
                                                    {canMutate &&
                                                        order.fulfillmentStatus === "UNFULFILLED" && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setDispatchTarget({
                                                                        id: order.id,
                                                                        orderCode: order.orderCode,
                                                                        customerName: order.customerName,
                                                                        customerPhone: order.customerPhone,
                                                                        fulfillmentMode: order.fulfillmentMode,
                                                                        deliveryFeeKobo: order.deliveryFeeKobo,
                                                                        riderFeeKobo: order.riderFeeKobo,
                                                                        riderName: order.riderName,
                                                                        riderPhone: order.riderPhone,
                                                                        estimatedDeliveryNote:
                                                                            order.estimatedDeliveryNote,
                                                                        totalKobo: order.totalKobo,
                                                                        amountPaidKobo: order.amountPaidKobo,
                                                                        isUnfulfilled: true,
                                                                    })
                                                                }
                                                                className="rounded-lg bg-foreground px-2.5 py-1 text-xs font-medium text-background"
                                                            >
                                                                Send rider
                                                            </button>
                                                        )}
                                                    {canMutate &&
                                                        order.fulfillmentStatus === "DISPATCHED" && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleQuickDeliver(order.id, order.orderCode)
                                                                }
                                                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white"
                                                            >
                                                                Delivered
                                                            </button>
                                                        )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Desktop Table */}
                            <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
                                <table className="w-full text-left text-sm">
                                    <thead className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                                        <tr>
                                            {canMutate && (
                                                <th className="w-10 px-3 py-3">
                                                    <input
                                                        type="checkbox"
                                                        checked={allSelected}
                                                        disabled={selectableOrderIds.length === 0}
                                                        onChange={toggleSelectAll}
                                                        aria-label="Select active orders"
                                                        className="h-4 w-4 rounded border-input disabled:opacity-30"
                                                    />
                                                </th>
                                            )}
                                            <th className="px-3 py-3 font-medium">Order</th>
                                            <th className="px-3 py-3 font-medium">Customer</th>
                                            <th className="px-3 py-3 font-medium">Items</th>
                                            <th className="px-3 py-3 font-medium">Status</th>
                                            <th className="px-3 py-3 text-right font-medium">
                                                Total / Balance
                                            </th>
                                            <th className="px-3 py-3 text-right font-medium">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {listData.orders.map((order) => {
                                            const selected = selectedIds.includes(order.id);
                                            const canPay =
                                                canMutate &&
                                                (order.fulfillmentStatus === "UNFULFILLED" ||
                                                    order.fulfillmentStatus === "DISPATCHED") &&
                                                order.balanceDueKobo > 0;
                                            return (
                                                <tr
                                                    key={order.id}
                                                    onClick={(e) => {
                                                        if ((e.target as HTMLElement).closest("a, button, input, label")) return;
                                                        router.push(`/orders/${order.id}`);
                                                    }}
                                                    className={cn(
                                                        "cursor-pointer transition-colors hover:bg-muted/30",
                                                        selected && "bg-secondary/40",
                                                    )}
                                                >
                                                    {canMutate && (
                                                        <td className="px-3 py-3">
                                                            {(order.fulfillmentStatus === "UNFULFILLED" ||
                                                                order.fulfillmentStatus === "DISPATCHED") && (
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={selected}
                                                                        onChange={() => toggleSelectOrder(order.id)}
                                                                        aria-label={`Select ${order.orderCode}`}
                                                                        className="h-4 w-4 rounded border-input"
                                                                    />
                                                                )}
                                                        </td>
                                                    )}
                                                    <td className="px-3 py-3">
                                                        <Link
                                                            href={`/orders/${order.id}`}
                                                            className="font-mono text-xs font-semibold text-foreground hover:underline"
                                                        >
                                                            {order.orderCode}
                                                        </Link>
                                                        <p className="text-[11px] text-muted-foreground">
                                                            {formatOrderDate(order.orderedAt)}
                                                        </p>
                                                    </td>
                                                    <td className="px-3 py-3">
                                                        <p className="font-medium text-foreground">
                                                            {order.customerName}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground">
                                                            {order.customerPhone ||
                                                                order.salesChannelName ||
                                                                "—"}
                                                        </p>
                                                    </td>
                                                    <td className="max-w-[220px] px-3 py-3">
                                                        <p className="truncate text-xs text-foreground">
                                                            {order.itemsPreview || `${order.itemCount} item(s)`}
                                                        </p>
                                                        {order.riderName && (
                                                            <p className="text-[11px] text-muted-foreground">
                                                                Rider: {order.riderName}
                                                            </p>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-3">
                                                        <div className="flex flex-wrap gap-1.5">
                                                            <FulfillmentBadge status={order.fulfillmentStatus} />
                                                            <PaymentBadge status={order.paymentStatus} />
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 text-right">
                                                        <p className="money font-semibold text-foreground">
                                                            {formatNaira(order.totalKobo)}
                                                        </p>
                                                        {order.balanceDueKobo > 0 &&
                                                            (order.fulfillmentStatus === "UNFULFILLED" ||
                                                                order.fulfillmentStatus === "DISPATCHED") && (
                                                                <p className="money text-[11px] font-medium text-rose-700">
                                                                    Owes {formatNaira(order.balanceDueKobo)}
                                                                </p>
                                                            )}
                                                    </td>
                                                    <td className="px-3 py-3 text-right">
                                                        <div className="inline-flex items-center gap-1.5">
                                                            {canPay && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setPaymentTarget({
                                                                            id: order.id,
                                                                            orderCode: order.orderCode,
                                                                            customerName: order.customerName,
                                                                            totalKobo: order.totalKobo,
                                                                            amountPaidKobo: order.amountPaidKobo,
                                                                            balanceDueKobo: order.balanceDueKobo,
                                                                        })
                                                                    }
                                                                    className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-secondary"
                                                                >
                                                                    Pay
                                                                </button>
                                                            )}
                                                            {canMutate &&
                                                                order.fulfillmentStatus === "UNFULFILLED" && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setDispatchTarget({
                                                                                id: order.id,
                                                                                orderCode: order.orderCode,
                                                                                customerName: order.customerName,
                                                                                customerPhone: order.customerPhone,
                                                                                fulfillmentMode: order.fulfillmentMode,
                                                                                deliveryFeeKobo: order.deliveryFeeKobo,
                                                                                riderFeeKobo: order.riderFeeKobo,
                                                                                riderName: order.riderName,
                                                                                riderPhone: order.riderPhone,
                                                                                estimatedDeliveryNote:
                                                                                    order.estimatedDeliveryNote,
                                                                                totalKobo: order.totalKobo,
                                                                                amountPaidKobo: order.amountPaidKobo,
                                                                                isUnfulfilled: true,
                                                                            })
                                                                        }
                                                                        className="rounded-lg bg-foreground px-2.5 py-1 text-xs font-medium text-background hover:opacity-90"
                                                                    >
                                                                        Dispatch
                                                                    </button>
                                                                )}
                                                            {canMutate &&
                                                                order.fulfillmentStatus === "DISPATCHED" && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            handleQuickDeliver(
                                                                                order.id,
                                                                                order.orderCode,
                                                                            )
                                                                        }
                                                                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                                                                    >
                                                                        Deliver
                                                                    </button>
                                                                )}
                                                            <Link
                                                                href={`/orders/${order.id}`}
                                                                className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
                                                            >
                                                                View
                                                            </Link>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}

                    {listData.filteredCount > 0 && (
                        <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-center text-xs text-muted-foreground sm:text-left">
                                Showing{" "}
                                {(activeFilters.page - 1) * listData.pageSize + 1}–
                                {Math.min(
                                    activeFilters.page * listData.pageSize,
                                    listData.filteredCount,
                                )}{" "}
                                of {listData.filteredCount} orders
                            </p>
                            <div className="grid grid-cols-2 gap-2 sm:flex">
                                <button
                                    type="button"
                                    disabled={activeFilters.page <= 1}
                                    onClick={() =>
                                        updateQueryParams({
                                            page:
                                                activeFilters.page <= 2
                                                    ? null
                                                    : String(activeFilters.page - 1),
                                        })
                                    }
                                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                    Previous
                                </button>
                                <button
                                    type="button"
                                    disabled={activeFilters.page >= pageCount}
                                    onClick={() =>
                                        updateQueryParams({
                                            page: String(activeFilters.page + 1),
                                        })
                                    }
                                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    Next
                                    <ChevronRight className="h-4 w-4" />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Sheets */}
            <NewOrderSheet
                open={newOrderOpen}
                onClose={() => setNewOrderOpen(false)}
                vendor={vendor}
                options={formOptions}
                onOrderCreated={() => router.refresh()}
            />

            <AssignDispatchSheet
                open={Boolean(dispatchTarget)}
                onClose={() => setDispatchTarget(null)}
                order={dispatchTarget}
                businessName={vendor.businessName}
                recentRiders={recentRiders}
                accounts={formOptions.accounts}
                onSuccess={() => router.refresh()}
            />

            <RecordPaymentSheet
                open={Boolean(paymentTarget)}
                onClose={() => setPaymentTarget(null)}
                order={paymentTarget}
                accounts={formOptions.accounts}
                onSuccess={() => router.refresh()}
            />

            {/* Batch Assign Rider Sheet */}
            <SlideOverSheet
                open={batchRiderOpen}
                onClose={() => setBatchRiderOpen(false)}
                title={`Send ${selectedIds.length} Orders with Rider`}
                subtitle="Attach one dispatch rider to all selected packages at once"
                width="md"
                footer={
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setBatchRiderOpen(false)}
                            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            disabled={batchBusy}
                            onClick={() =>
                                handleBatchStatus(selectedIds, "DISPATCHED", {
                                    name: batchRiderName,
                                    phone: batchRiderPhone,
                                    eta: batchRiderEta,
                                })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
                        >
                            <Check className="h-4 w-4" />
                            {batchBusy ? "Updating..." : "Mark All With Rider"}
                        </button>
                    </div>
                }
            >
                <div className="space-y-4">
                    {recentRiders.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="text-xs font-medium text-muted-foreground">
                                Recent riders (tap to fill)
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {recentRiders.map((r, idx) => (
                                    <button
                                        key={`${r.riderName}-${idx}`}
                                        type="button"
                                        onClick={() => {
                                            setBatchRiderName(r.riderName ?? "");
                                            setBatchRiderPhone(r.riderPhone ?? "");
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs hover:bg-secondary"
                                    >
                                        <Bike className="h-3.5 w-3.5 text-muted-foreground" />
                                        {r.riderName || r.riderPhone}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className="space-y-2.5">
                        <input
                            type="text"
                            value={batchRiderName}
                            onChange={(e) => setBatchRiderName(e.target.value)}
                            placeholder="Rider name (optional)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                        <input
                            type="tel"
                            value={batchRiderPhone}
                            onChange={(e) => setBatchRiderPhone(e.target.value)}
                            placeholder="Rider phone (optional)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                        <input
                            type="text"
                            value={batchRiderEta}
                            onChange={(e) => setBatchRiderEta(e.target.value)}
                            placeholder="ETA note (e.g. Today 3 PM – 6 PM)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                    </div>
                </div>
            </SlideOverSheet>
        </div>
    );
}