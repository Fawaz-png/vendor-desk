"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
    ReceiptText,
    ShoppingBag,
    Wallet,
} from "lucide-react";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { GettingStartedGuide } from "./getting-started-guide";
import { markStorefrontShared } from "../lib/getting-started-progress";

export type OverviewAccount = {
    id: string;
    name: string;
    type: "CASH" | "BANK" | "MOBILE_MONEY";
    bankName: string | null;
    accountNumber: string | null;
    balanceKobo: number;
    isDefaultCheckout: boolean;
};

export type OverviewOrder = {
    id: string;
    orderCode: string;
    customerName: string;
    totalKobo: number;
    paymentStatus: "UNPAID" | "PART_PAID" | "PAID" | "PART_REFUNDED" | "REFUNDED";
    fulfillmentStatus?: "UNFULFILLED" | "DISPATCHED" | "COMPLETED" | "CANCELLED";
    itemsPreview?: string;
    createdAt: Date;
};

type DashboardOverviewProps = {
    workspaceId: string;
    firstName: string;
    businessName: string;
    storefrontUrl: string;
    accounts: OverviewAccount[];
    canViewFinancials: boolean;
    canCreateOrders: boolean;
    totalBalanceKobo: number;
    monthlyMoneyInKobo: number;
    monthlyMoneyOutKobo: number;
    customersOweKobo: number;
    youOweKobo: number;
    productsCount: number;
    ordersCount: number;
    recentOrders: OverviewOrder[];
    monthLabel: string;
    inventoryAlerts: {
        lowStockCount: number;
        outOfStockCount: number;
        missingCostCount: number;
    };
};

export function DashboardOverview({
    workspaceId,
    firstName,
    businessName,
    storefrontUrl,
    accounts,
    canViewFinancials,
    canCreateOrders,
    totalBalanceKobo,
    monthlyMoneyInKobo,
    monthlyMoneyOutKobo,
    customersOweKobo,
    youOweKobo,
    productsCount,
    ordersCount,
    recentOrders,
    monthLabel,
    inventoryAlerts,
}: DashboardOverviewProps) {
    const router = useRouter();
    const [hideBalances, setHideBalances] = useState(false);
    const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
    const [copiedLink, setCopiedLink] = useState(false);

    const activeAccount =
        selectedAccountId === "ALL"
            ? null
            : (accounts.find((a) => a.id === selectedAccountId) ?? null);

    const displayedBalanceKobo = activeAccount
        ? activeAccount.balanceKobo
        : totalBalanceKobo;
    const stockAlertCount =
        inventoryAlerts.lowStockCount +
        inventoryAlerts.outOfStockCount +
        inventoryAlerts.missingCostCount;

    function renderAmount(kobo: number) {
        return hideBalances ? "₦••••••" : formatNaira(kobo);
    }

    function paymentStatusLabel(status: OverviewOrder["paymentStatus"]) {
        return status === "PART_PAID"
            ? "Part paid"
            : status === "UNPAID"
                ? "Unpaid"
                : status === "PART_REFUNDED"
                    ? "Part refunded"
                    : status === "REFUNDED"
                        ? "Refunded"
                        : "Paid";
    }

    function fulfillmentStatusLabel(
        status: OverviewOrder["fulfillmentStatus"] | undefined,
    ) {
        if (!status) return null;
        return status === "UNFULFILLED"
            ? "To pack"
            : status === "DISPATCHED"
                ? "With rider"
                : status === "COMPLETED"
                    ? "Delivered"
                    : "Cancelled";
    }

    async function handleCopyStorefront(): Promise<boolean> {
        try {
            await navigator.clipboard.writeText(storefrontUrl);
            markStorefrontShared(workspaceId);
            setCopiedLink(true);
            toast.success("Storefront link copied");
            setTimeout(() => setCopiedLink(false), 2000);
            return true;
        } catch {
            toast.error("Could not copy link");
            return false;
        }
    }

    return (
        <div className="space-y-6">
            {/* Compact Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        {businessName}
                    </h1>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Welcome back, {firstName} · Track stock, orders, and cash in one place
                    </p>
                </div>

                <div className="flex items-center justify-between gap-2 sm:justify-end">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            aria-label={
                                stockAlertCount > 0
                                    ? `${stockAlertCount} stock alerts`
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
                                    Stock alerts
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {stockAlertCount > 0
                                        ? "Tap an alert to review your stock."
                                        : "You’re all caught up."}
                                </p>
                            </div>
                            {inventoryAlerts.outOfStockCount > 0 && (
                                <DropdownMenuItem
                                    onClick={() => router.push("/inventory")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    {inventoryAlerts.outOfStockCount} out of stock{" "}
                                    {inventoryAlerts.outOfStockCount === 1 ? "item" : "items"}
                                </DropdownMenuItem>
                            )}
                            {inventoryAlerts.lowStockCount > 0 && (
                                <DropdownMenuItem
                                    onClick={() => router.push("/inventory")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    {inventoryAlerts.lowStockCount} running low{" "}
                                    {inventoryAlerts.lowStockCount === 1 ? "item" : "items"}
                                </DropdownMenuItem>
                            )}
                            {inventoryAlerts.missingCostCount > 0 && (
                                <DropdownMenuItem
                                    onClick={() => router.push("/inventory")}
                                    className="cursor-pointer rounded-lg"
                                >
                                    {inventoryAlerts.missingCostCount}{" "}
                                    {inventoryAlerts.missingCostCount === 1 ? "item" : "items"}{" "}
                                    missing its purchase price
                                </DropdownMenuItem>
                            )}
                            {stockAlertCount === 0 && (
                                <p className="px-2.5 pb-2 text-xs text-muted-foreground">
                                    No low-stock or missing purchase-price alerts right now.
                                </p>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>

                    {canCreateOrders && (
                        <Link
                            href="/orders?new=1"
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-foreground px-4 text-xs font-semibold text-background transition-opacity hover:opacity-90 sm:text-sm"
                        >
                            <ShoppingBag className="h-4 w-4" />
                            New order
                        </Link>
                    )}
                </div>
            </div>

            {/* Main Grid: Hero + Quick Actions on Left, 2x2 Money Grid on Right */}
            <div className="grid gap-5 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                    {/* Dark Contrast Balance Card */}
                    <section className="rounded-2xl bg-[#18181B] p-5 text-[#FAF9F7] shadow-sm sm:p-6">
                        <div className="flex items-center justify-between">
                            <p className="text-xs font-medium text-zinc-400">
                                {activeAccount ? activeAccount.name : "Current balance"}
                            </p>
                            {canViewFinancials && (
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
                            )}
                        </div>

                        {canViewFinancials ? (
                            <p className="money mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                                {renderAmount(displayedBalanceKobo)}
                            </p>
                        ) : (
                            <p className="mt-2 text-sm text-zinc-300">
                                Balance details are only available to owners and accountants.
                            </p>
                        )}

                        {canViewFinancials && activeAccount?.accountNumber ? (
                            <p className="mt-1 font-mono text-xs text-zinc-400">
                                {activeAccount.bankName ? `${activeAccount.bankName} · ` : ""}
                                {activeAccount.accountNumber}
                            </p>
                        ) : canViewFinancials ? (
                            <p className="mt-1 text-xs text-zinc-400">
                                {accounts.length > 0
                                    ? `Across ${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`
                                    : "No financial accounts have been set up yet."}
                            </p>
                        ) : null}

                        {canViewFinancials && accounts.length > 0 && (
                            <div className="-mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-0.5">
                                <button
                                    type="button"
                                    onClick={() => setSelectedAccountId("ALL")}
                                    className={cn(
                                        "shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                                        selectedAccountId === "ALL"
                                            ? "bg-white text-zinc-950"
                                            : "bg-white/10 text-zinc-300 hover:bg-white/15",
                                    )}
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
                                            className={cn(
                                                "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                                                active
                                                    ? "bg-white text-zinc-950"
                                                    : "bg-white/10 text-zinc-300 hover:bg-white/15",
                                            )}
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
                        )}
                    </section>

                    {/* Quick Action Strip */}
                    <section className="grid grid-cols-4 gap-2.5 sm:gap-3">
                        <Link
                            href="/inventory"
                            className="editorial-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                <Package className="h-4 w-4" />
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                Stock
                            </span>
                        </Link>

                        <Link
                            href="/products"
                            className="editorial-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-foreground">
                                <ShoppingBag className="h-4 w-4" />
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                My items
                            </span>
                        </Link>

                        <Link
                            href="/settings"
                            className="editorial-card flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card px-2 py-3.5 text-center transition-colors hover:bg-muted/60 active:scale-[0.98]"
                        >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-foreground">
                                <ReceiptText className="h-4 w-4" />
                            </span>
                            <span className="text-[11px] font-medium text-foreground sm:text-xs">
                                Settings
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

                {/* Right Column (5 cols): Clickable 2x2 Money Grid */}
                <section className="editorial-card flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card lg:col-span-5">
                    <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                        <div>
                            <h2 className="text-sm font-semibold text-foreground">
                                Money summary
                            </h2>
                            <p className="text-[11px] text-muted-foreground">{monthLabel}</p>
                        </div>
                        {canViewFinancials && (
                            <span className="text-[11px] text-muted-foreground">
                                Tap any figure to inspect
                            </span>
                        )}
                    </div>

                    {canViewFinancials ? (
                        <div className="grid flex-1 grid-cols-2 divide-x divide-y divide-border">
                            <Link
                                href="/orders?tab=insights"
                                className="group p-4 transition-colors hover:bg-muted/40 sm:p-5"
                            >
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                    <ArrowDownLeft className="h-4 w-4" />
                                </span>
                                <p className="mt-3 text-xs text-muted-foreground group-hover:text-foreground">
                                    Money received
                                </p>
                                <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                    {renderAmount(monthlyMoneyInKobo)}
                                </p>
                            </Link>

                            <Link
                                href="/inventory"
                                className="group p-4 transition-colors hover:bg-muted/40 sm:p-5"
                            >
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-50 text-rose-700">
                                    <ArrowUpRight className="h-4 w-4" />
                                </span>
                                <p className="mt-3 text-xs text-muted-foreground group-hover:text-foreground">
                                    Money spent
                                </p>
                                <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                    {renderAmount(monthlyMoneyOutKobo)}
                                </p>
                            </Link>

                            <Link
                                href="/orders?payment=UNPAID&sort=highest_balance"
                                className="group p-4 transition-colors hover:bg-muted/40 sm:p-5"
                            >
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                                    <Clock className="h-4 w-4" />
                                </span>
                                <p className="mt-3 text-xs text-muted-foreground group-hover:text-foreground">
                                    Customers still owe
                                </p>
                                <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                    {renderAmount(customersOweKobo)}
                                </p>
                            </Link>

                            <Link
                                href="/inventory"
                                className="group p-4 transition-colors hover:bg-muted/40 sm:p-5"
                            >
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-foreground">
                                    <ReceiptText className="h-4 w-4" />
                                </span>
                                <p className="mt-3 text-xs text-muted-foreground group-hover:text-foreground">
                                    You still owe
                                </p>
                                <p className="money mt-1 text-base font-semibold text-foreground sm:text-lg">
                                    {renderAmount(youOweKobo)}
                                </p>
                            </Link>
                        </div>
                    ) : (
                        <div className="flex flex-1 items-center px-5 py-8 text-sm text-muted-foreground">
                            Money details are only available to workspace owners and accountants.
                        </div>
                    )}

                    <div className="flex items-center justify-between border-t border-border bg-muted/40 px-5 py-3 text-xs text-muted-foreground">
                        <span>
                            {ordersCount} {ordersCount === 1 ? "order" : "orders"} ·{" "}
                            {productsCount} {productsCount === 1 ? "item" : "items"}
                        </span>
                        <Link
                            href="/orders"
                            className="font-medium text-foreground hover:underline"
                        >
                            All orders
                        </Link>
                    </div>
                </section>
            </div>

            <GettingStartedGuide
                workspaceId={workspaceId}
                productsCount={productsCount}
                ordersCount={ordersCount}
                canCreateOrders={canCreateOrders}
                onCopyStorefront={handleCopyStorefront}
            />

            {/* Recent Orders */}
            <section className="editorial-card rounded-2xl border border-border bg-card p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold text-foreground">
                        Recent orders
                    </h2>
                    {recentOrders.length > 0 && (
                        <Link
                            href="/orders"
                            className="inline-flex min-h-10 items-center gap-1 text-xs font-medium text-foreground hover:underline"
                        >
                            View all <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                    )}
                </div>
                {!canViewFinancials ? (
                    <div className="mt-3">
                        <p className="text-sm text-muted-foreground">
                            Order details are only available to workspace owners and accountants.
                        </p>
                        <Link
                            href={canCreateOrders ? "/orders?new=1" : "/orders"}
                            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background hover:opacity-90"
                        >
                            <ShoppingBag className="h-4 w-4" />
                            {canCreateOrders ? "Create an order" : "View orders"}
                        </Link>
                    </div>
                ) : recentOrders.length === 0 ? (
                    <div>
                        <p className="mt-3 rounded-xl border border-dashed border-border bg-background/60 px-5 py-8 text-center text-sm text-muted-foreground">
                            No orders have been recorded yet.
                        </p>
                        <Link
                            href={canCreateOrders ? "/orders?new=1" : "/orders"}
                            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background hover:opacity-90"
                        >
                            <ShoppingBag className="h-4 w-4" />
                            {canCreateOrders ? "Create your first order" : "View orders"}
                        </Link>
                    </div>
                ) : (
                    <div className="mt-4 divide-y divide-border">
                        {recentOrders.map((order) => {
                            const fLabel = fulfillmentStatusLabel(order.fulfillmentStatus);
                            return (
                                <Link
                                    key={order.id}
                                    href={`/orders/${order.id}`}
                                    className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-muted/40"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-medium text-foreground">
                                            {order.customerName}
                                        </p>
                                        {order.itemsPreview && (
                                            <p className="truncate text-xs text-foreground/80">
                                                {order.itemsPreview}
                                            </p>
                                        )}
                                        <p className="text-xs text-muted-foreground">
                                            {order.orderCode} ·{" "}
                                            {fLabel ? `${fLabel} · ` : ""}
                                            {paymentStatusLabel(order.paymentStatus)} ·{" "}
                                            {new Intl.DateTimeFormat("en-NG", {
                                                dateStyle: "medium",
                                                timeZone: "Africa/Lagos",
                                            }).format(new Date(order.createdAt))}
                                        </p>
                                    </div>
                                    <p className="money text-sm font-semibold text-foreground">
                                        {renderAmount(order.totalKobo)}
                                    </p>
                                </Link>
                            );
                        })}
                    </div>
                )}
            </section>
        </div>
    );
}