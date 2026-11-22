"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
    ArrowDownLeft,
    ArrowUpRight,
    Bell,
    Check,
    Clock,
    Copy,
    Eye,
    EyeOff,
    Landmark,
    Package,
    Plus,
    ReceiptText,
    ShoppingBag,
    Wallet,
} from "lucide-react";
import { formatNaira } from "@/shared/lib/money";
import { useRouter } from "next/navigation";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";

export type OverviewAccount = {
    id: string;
    name: string;
    type: "CASH" | "BANK" | "MOBILE_MONEY";
    bankName: string | null;
    accountNumber: string | null;
    openingBalanceKobo: number;
    isDefaultCheckout: boolean;
};

type DashboardOverviewProps = {
    firstName: string;
    businessName: string;
    storefrontUrl: string;
    orderPrefix: string;
    nextOrderSeq: number;
    accounts: OverviewAccount[];
    totalBalanceKobo: number;
    productsCount: number;
    ordersCount: number;
    monthLabel: string;
    inventoryAlerts: {
        lowStockCount: number;
        outOfStockCount: number;
        missingCostCount: number;
    };
};

const ORDER_TABS = ["All", "Pending", "Paid", "Part-paid"] as const;

export function DashboardOverview({
    firstName,
    businessName,
    storefrontUrl,
    orderPrefix,
    nextOrderSeq,
    accounts,
    totalBalanceKobo,
    productsCount,
    ordersCount,
    monthLabel,
    inventoryAlerts,
}: DashboardOverviewProps) {
    const router = useRouter();
    const [hideBalances, setHideBalances] = useState(false);
    const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
    const [orderTab, setOrderTab] = useState<(typeof ORDER_TABS)[number]>("All");
    const [copiedLink, setCopiedLink] = useState(false);

    const activeAccount =
        selectedAccountId === "ALL"
            ? null
            : (accounts.find((a) => a.id === selectedAccountId) ?? null);

    const displayedBalanceKobo = activeAccount
        ? activeAccount.openingBalanceKobo
        : totalBalanceKobo;
    const stockAlertCount =
        inventoryAlerts.lowStockCount +
        inventoryAlerts.outOfStockCount +
        inventoryAlerts.missingCostCount;

    function renderAmount(kobo: number) {
        return hideBalances ? "₦••••••" : formatNaira(kobo);
    }

    async function handleCopyStorefront() {
        try {
            await navigator.clipboard.writeText(storefrontUrl);
            setCopiedLink(true);
            toast.success("Storefront link copied");
            setTimeout(() => setCopiedLink(false), 2000);
        } catch {
            toast.error("Could not copy link");
        }
    }

    return (
        <div className="space-y-6">
            {/* Compact Header */}
            <div className="flex items-end justify-between gap-4">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        {businessName}
                    </h1>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Welcome back, {firstName}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            aria-label={
                                stockAlertCount > 0
                                    ? `${stockAlertCount} inventory notifications`
                                    : "Notifications"
                            }
                            className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-muted/60"
                        >
                            <Bell className="h-4 w-4" />
                            {stockAlertCount > 0 && (
                                <span className="absolute -right-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
                                    {stockAlertCount > 99 ? "99+" : stockAlertCount}
                                </span>
                            )}
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            className="w-72 rounded-xl border border-border p-2"
                        >
                            <div className="px-2.5 py-2">
                                <p className="text-sm font-semibold text-foreground">
                                    Inventory alerts
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {stockAlertCount > 0
                                        ? "A few items may need your attention."
                                        : "You’re all caught up."}
                                </p>
                            </div>
                            {inventoryAlerts.outOfStockCount > 0 && (
                                <DropdownMenuItem
                                    onClick={() => router.push("/inventory")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    {inventoryAlerts.outOfStockCount} out of stock
                                    {inventoryAlerts.outOfStockCount === 1 ? " item" : " items"}
                                </DropdownMenuItem>
                            )}
                            {inventoryAlerts.lowStockCount > 0 && (
                                <DropdownMenuItem
                                    onClick={() => router.push("/inventory")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    {inventoryAlerts.lowStockCount} running low
                                    {inventoryAlerts.lowStockCount === 1 ? " item" : " items"}
                                </DropdownMenuItem>
                            )}
                            {inventoryAlerts.missingCostCount > 0 && (
                                <DropdownMenuItem
                                    onClick={() => router.push("/inventory")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    {inventoryAlerts.missingCostCount} missing cost
                                    {inventoryAlerts.missingCostCount === 1 ? "" : "s"}
                                </DropdownMenuItem>
                            )}
                            {stockAlertCount === 0 && (
                                <p className="px-2.5 pb-2 text-xs text-muted-foreground">
                                    No low-stock or missing-cost alerts right now.
                                </p>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Link
                        href="/orders"
                        className="hidden h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background transition-opacity hover:opacity-90 sm:inline-flex"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        New order
                    </Link>
                </div>
            </div>

            {/* Main Grid: Hero + Quick Actions on Left, 2x2 Money Grid on Right (Desktop) */}
            <div className="grid gap-5 lg:grid-cols-12">
                {/* Left Column (7 cols): Hero Balance Card + 4-Icon Quick Action Strip */}
                <div className="space-y-4 lg:col-span-7">
                    {/* Dark Espresso Contrast Balance Card */}
                    <section className="rounded-2xl bg-[#18181B] p-5 text-[#FAF9F7] shadow-sm sm:p-6">
                        <div className="flex items-center justify-between">
                            <p className="text-xs font-medium text-zinc-400">
                                {activeAccount ? activeAccount.name : "Total balance"}
                            </p>
                            <button
                                type="button"
                                onClick={() => setHideBalances((v) => !v)}
                                aria-label={hideBalances ? "Show balances" : "Hide balances"}
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/10 text-zinc-200 transition-colors hover:bg-white/15"
                            >
                                {hideBalances ? (
                                    <EyeOff className="h-4 w-4" />
                                ) : (
                                    <Eye className="h-4 w-4" />
                                )}
                            </button>
                        </div>

                        <p className="money mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                            {renderAmount(displayedBalanceKobo)}
                        </p>

                        {activeAccount?.accountNumber ? (
                            <p className="mt-1 font-mono text-xs text-zinc-400">
                                {activeAccount.bankName ? `${activeAccount.bankName} · ` : ""}
                                {activeAccount.accountNumber}
                            </p>
                        ) : (
                            <p className="mt-1 text-xs text-zinc-400">
                                Across {accounts.length}{" "}
                                {accounts.length === 1 ? "account" : "accounts"} · Next order{" "}
                                <span className="font-mono text-zinc-300">
                                    {orderPrefix}-{nextOrderSeq}
                                </span>
                            </p>
                        )}

                        {/* Horizontally Scrollable Account Pills */}
                        <div className="-mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-0.5">
                            <button
                                type="button"
                                onClick={() => setSelectedAccountId("ALL")}
                                className={`shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${selectedAccountId === "ALL"
                                        ? "bg-white text-zinc-950"
                                        : "bg-white/10 text-zinc-300 hover:bg-white/15"
                                    }`}
                            >
                                All accounts
                            </button>
                            {accounts.map((acc) => {
                                const active = selectedAccountId === acc.id;
                                return (
                                    <button
                                        key={acc.id}
                                        type="button"
                                        onClick={() => setSelectedAccountId(acc.id)}
                                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${active
                                                ? "bg-white text-zinc-950"
                                                : "bg-white/10 text-zinc-300 hover:bg-white/15"
                                            }`}
                                    >
                                        {acc.type === "CASH" ? (
                                            <Wallet className="h-3 w-3" />
                                        ) : (
                                            <Landmark className="h-3 w-3" />
                                        )}
                                        {acc.name}
                                    </button>
                                );
                            })}
                        </div>
                    </section>

                    {/* 4-Icon Mobile-First Quick Action Strip */}
                    <section className="grid grid-cols-4 gap-2.5 sm:gap-3">
                        <Link
                            href="/orders"
                            className="editorial-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                <ShoppingBag className="h-4 w-4" />
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                New order
                            </span>
                        </Link>

                        <Link
                            href="/ledger"
                            className="editorial-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-50 text-rose-700">
                                <ReceiptText className="h-4 w-4" />
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                Record expense
                            </span>
                        </Link>

                        <Link
                            href="/products"
                            className="editorial-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-foreground">
                                <Package className="h-4 w-4" />
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                Product
                            </span>
                        </Link>

                        <button
                            type="button"
                            onClick={handleCopyStorefront}
                            className="editorial-card flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-foreground">
                                {copiedLink ? (
                                    <Check className="h-4 w-4 text-emerald-700" />
                                ) : (
                                    <Copy className="h-4 w-4" />
                                )}
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                {copiedLink ? "Copied" : "Copy link"}
                            </span>
                        </button>
                    </section>
                </div>

                {/* Right Column (5 cols): Unified 2x2 Money Grid */}
                <section className="editorial-card flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card lg:col-span-5">
                    <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                        <div>
                            <h2 className="text-sm font-semibold text-foreground">
                                Money summary
                            </h2>
                            <p className="text-[11px] text-muted-foreground">{monthLabel}</p>
                        </div>
                        <Link
                            href="/ledger"
                            className="text-xs font-medium text-accent-foreground hover:underline"
                        >
                            Open tracker
                        </Link>
                    </div>

                    <div className="grid flex-1 grid-cols-2 divide-x divide-y divide-border">
                        <div className="p-4 sm:p-5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                <ArrowDownLeft className="h-4 w-4" />
                            </span>
                            <p className="mt-3 text-xs text-muted-foreground">Money in</p>
                            <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                {renderAmount(0)}
                            </p>
                        </div>

                        <div className="p-4 sm:p-5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-50 text-rose-700">
                                <ArrowUpRight className="h-4 w-4" />
                            </span>
                            <p className="mt-3 text-xs text-muted-foreground">Money out</p>
                            <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                {renderAmount(0)}
                            </p>
                        </div>

                        <div className="p-4 sm:p-5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                                <Clock className="h-4 w-4" />
                            </span>
                            <p className="mt-3 text-xs text-muted-foreground">
                                Customers owe
                            </p>
                            <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                {renderAmount(0)}
                            </p>
                        </div>

                        <div className="p-4 sm:p-5">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
                                <ReceiptText className="h-4 w-4" />
                            </span>
                            <p className="mt-3 text-xs text-muted-foreground">You owe</p>
                            <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                {renderAmount(0)}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-border bg-muted/40 px-5 py-3 text-xs text-muted-foreground">
                        <span>
                            {ordersCount} {ordersCount === 1 ? "order" : "orders"} ·{" "}
                            {productsCount} {productsCount === 1 ? "product" : "products"}
                        </span>
                        <Link
                            href="/settings"
                            className="font-medium text-foreground hover:underline"
                        >
                            Settings
                        </Link>
                    </div>
                </section>
            </div>

            {/* Recent Orders with Status Tabs */}
            <section className="editorial-card rounded-2xl border border-border bg-card p-5 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <h2 className="text-sm font-semibold text-foreground">
                        Recent orders
                    </h2>

                    <div className="flex items-center gap-1.5 overflow-x-auto">
                        {ORDER_TABS.map((tab) => {
                            const active = orderTab === tab;
                            return (
                                <button
                                    key={tab}
                                    type="button"
                                    onClick={() => setOrderTab(tab)}
                                    className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${active
                                            ? "bg-foreground text-background"
                                            : "bg-secondary text-muted-foreground hover:text-foreground"
                                        }`}
                                >
                                    {tab}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background/60 px-6 py-10 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                        <ShoppingBag className="h-4 w-4" />
                    </div>
                    <p className="mt-3 text-sm font-medium text-foreground">
                        No {orderTab === "All" ? "" : `${orderTab.toLowerCase()} `}orders
                        yet
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                        Log an order from a DM or share your storefront link to start
                        tracking sales and receipts.
                    </p>
                    <Link
                        href="/orders"
                        className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Record first order
                    </Link>
                </div>
            </section>
        </div>
    );
}