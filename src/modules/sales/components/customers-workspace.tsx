"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
    MessageCircle,
    Repeat,
    Search,
    ShoppingBag,
    Users,
    Wallet,
    X,
} from "lucide-react";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import { buildWhatsAppUrl } from "../lib/whatsapp-messages";
import type {
    CustomerFilterOption,
    CustomerSortOption,
    listCustomers,
} from "../customer-queries";

export type CustomersListData = Awaited<ReturnType<typeof listCustomers>>;

type CustomersWorkspaceProps = {
    vendor: {
        businessName: string;
    };
    role: "OWNER" | "STAFF" | "ACCOUNTANT";
    data: CustomersListData;
    activeFilters: {
        search: string;
        filter: CustomerFilterOption;
        sort: CustomerSortOption;
    };
};

function formatShortDate(date: Date | string | null) {
    if (!date) return "No orders yet";
    return new Intl.DateTimeFormat("en-NG", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
    }).format(new Date(date));
}

function buildCustomerBalanceReminder(input: {
    businessName: string;
    customerName: string;
    outstandingKobo: number;
    account: CustomersListData["defaultCheckoutAccount"];
}) {
    const lines = [
        `Hi ${input.customerName},`,
        `Just a quick reminder regarding your outstanding balance of *${formatNaira(input.outstandingKobo)}* with *${input.businessName}*.`,
    ];

    if (input.account?.accountNumber) {
        lines.push("");
        lines.push("Payment details:");
        if (input.account.bankName) lines.push(`Bank: ${input.account.bankName}`);
        lines.push(`Account No: ${input.account.accountNumber}`);
        lines.push(`Account Name: ${input.businessName}`);
    }

    lines.push("");
    lines.push("Please send a screenshot once done. Thank you!");
    return lines.join("\n");
}

export function CustomersWorkspace({
    vendor,
    role,
    data,
    activeFilters,
}: CustomersWorkspaceProps) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const canViewFinancials = role === "OWNER" || role === "ACCOUNTANT";

    const [searchDraft, setSearchDraft] = useState(activeFilters.search);

    function updateQueryParams(
        updates: Record<string, string | null | undefined>,
    ) {
        const params = new URLSearchParams(searchParams.toString());
        for (const [key, value] of Object.entries(updates)) {
            if (!value || value === "all" || value === "recent") {
                params.delete(key);
            } else {
                params.set(key, value);
            }
        }
        const qs = params.toString();
        router.push(qs ? `${pathname}?${qs}` : pathname);
    }

    function handleSearchSubmit(e: React.FormEvent) {
        e.preventDefault();
        updateQueryParams({ q: searchDraft.trim() || null });
    }

    const isTrulyEmpty =
        data.summary.totalCustomers === 0 &&
        !activeFilters.search &&
        activeFilters.filter === "all";

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        Customers
                    </h1>
                    <p className="text-xs text-muted-foreground sm:text-sm">
                        Saved automatically from every order — see repeat buyers and follow
                        up on balances in one tap.
                    </p>
                </div>

                <Link
                    href="/orders?new=1"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 sm:text-sm"
                >
                    <ShoppingBag className="h-4 w-4" />
                    New Order
                </Link>
            </div>

            {/* Summary Pulse Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                    type="button"
                    onClick={() => updateQueryParams({ filter: "all" })}
                    className={cn(
                        "rounded-xl border p-4 text-left transition-colors",
                        activeFilters.filter === "all"
                            ? "border-foreground bg-secondary/50"
                            : "border-border bg-card hover:bg-muted/40",
                    )}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">
                            Total customers
                        </span>
                        <Users className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                        {data.summary.totalCustomers}
                    </p>
                </button>

                <button
                    type="button"
                    onClick={() =>
                        updateQueryParams({
                            filter: activeFilters.filter === "repeat" ? "all" : "repeat",
                        })
                    }
                    className={cn(
                        "rounded-xl border p-4 text-left transition-colors",
                        activeFilters.filter === "repeat"
                            ? "border-emerald-400 bg-emerald-50/70"
                            : "border-border bg-card hover:bg-muted/40",
                    )}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Repeat buyers</span>
                        <Repeat className="h-4 w-4 text-emerald-600" />
                    </div>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                        {data.summary.repeatBuyersCount}
                    </p>
                    <p className="text-[11px] text-muted-foreground">2+ orders placed</p>
                </button>

                <button
                    type="button"
                    onClick={() =>
                        updateQueryParams({
                            filter: activeFilters.filter === "owes" ? "all" : "owes",
                            sort: "highest_balance",
                        })
                    }
                    className={cn(
                        "rounded-xl border p-4 text-left transition-colors",
                        activeFilters.filter === "owes"
                            ? "border-rose-300 bg-rose-50/60"
                            : "border-border bg-card hover:bg-muted/40",
                    )}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Owes balance</span>
                        <Wallet className="h-4 w-4 text-rose-600" />
                    </div>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                        {canViewFinancials && data.summary.totalOutstandingKobo !== null ? (
                            <span className="money">
                                {formatNaira(data.summary.totalOutstandingKobo)}
                            </span>
                        ) : (
                            data.summary.owesBalanceCount
                        )}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                        {data.summary.owesBalanceCount} customer
                        {data.summary.owesBalanceCount === 1 ? "" : "s"}
                    </p>
                </button>
            </div>

            {isTrulyEmpty ? (
                <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-foreground">
                        <Users className="h-6 w-6" />
                    </div>
                    <h2 className="mt-4 text-base font-semibold text-foreground">
                        No customers yet
                    </h2>
                    <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground sm:text-sm">
                        You don’t need to build a phonebook manually — every customer who
                        orders from your storefront or WhatsApp paste shows up here
                        automatically.
                    </p>
                </div>
            ) : (
                <div className="space-y-4">
                    {/* Search + Sort */}
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <form
                            onSubmit={handleSearchSubmit}
                            className="relative flex-1 sm:max-w-sm"
                        >
                            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                            <input
                                type="text"
                                value={searchDraft}
                                onChange={(e) => setSearchDraft(e.target.value)}
                                placeholder="Search name, phone, or Instagram..."
                                className="w-full rounded-lg border border-input bg-card py-2 pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                            />
                            {searchDraft && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchDraft("");
                                        updateQueryParams({ q: null });
                                    }}
                                    aria-label="Clear search"
                                    className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </form>

                        <select
                            value={activeFilters.sort}
                            onChange={(e) => updateQueryParams({ sort: e.target.value })}
                            aria-label="Sort customers"
                            className="rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground sm:text-sm"
                        >
                            <option value="recent">Most recent order</option>
                            <option value="most_orders">Most orders</option>
                            {canViewFinancials && (
                                <option value="highest_spend">Highest spend</option>
                            )}
                            <option value="highest_balance">Highest balance owed</option>
                            <option value="name_az">Name A–Z</option>
                        </select>
                    </div>

                    {/* Filter Pills */}
                    <div className="flex flex-wrap gap-1.5">
                        {(
                            [
                                { value: "all", label: "All" },
                                { value: "owes", label: "Owes balance" },
                                { value: "repeat", label: "Repeat buyers" },
                            ] as const
                        ).map((pill) => (
                            <button
                                key={pill.value}
                                type="button"
                                onClick={() => updateQueryParams({ filter: pill.value })}
                                className={cn(
                                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                    activeFilters.filter === pill.value
                                        ? "border-foreground bg-foreground text-background"
                                        : "border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground",
                                )}
                            >
                                {pill.label}
                            </button>
                        ))}
                    </div>

                    {data.customers.length === 0 ? (
                        <div className="rounded-xl border border-border bg-card py-10 text-center">
                            <p className="text-sm font-medium text-foreground">
                                No customers match this filter
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchDraft("");
                                    updateQueryParams({ q: null, filter: "all" });
                                }}
                                className="mt-2 text-xs font-medium text-foreground underline"
                            >
                                Show all customers
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* Mobile Cards */}
                            <div className="space-y-2.5 md:hidden">
                                {data.customers.map((c) => {
                                    const reminderUrl =
                                        c.outstandingKobo > 0
                                            ? buildWhatsAppUrl(
                                                c.phone,
                                                buildCustomerBalanceReminder({
                                                    businessName: vendor.businessName,
                                                    customerName: c.name,
                                                    outstandingKobo: c.outstandingKobo,
                                                    account: data.defaultCheckoutAccount,
                                                }),
                                            )
                                            : null;

                                    return (
                                        <div
                                            key={c.id}
                                            className="rounded-xl border border-border bg-card p-3.5"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <Link
                                                        href={`/customers/${c.id}`}
                                                        className="text-sm font-semibold text-foreground hover:underline"
                                                    >
                                                        {c.name}
                                                    </Link>
                                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                                        {c.phone ||
                                                            (c.instagramHandle
                                                                ? `@${c.instagramHandle}`
                                                                : "No contact info")}
                                                    </p>
                                                </div>

                                                <div className="text-right shrink-0">
                                                    <p className="text-xs font-semibold text-foreground">
                                                        {c.orderCount} order{c.orderCount === 1 ? "" : "s"}
                                                    </p>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {formatShortDate(c.lastOrderAt)}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {c.lifetimeSpendKobo !== null && (
                                                        <span className="money text-muted-foreground">
                                                            Spent {formatNaira(c.lifetimeSpendKobo)}
                                                        </span>
                                                    )}
                                                    {c.outstandingKobo > 0 && (
                                                        <span className="money font-semibold text-rose-700">
                                                            Owes {formatNaira(c.outstandingKobo)}
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-1.5">
                                                    {reminderUrl && (
                                                        <a
                                                            href={reminderUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-900"
                                                        >
                                                            <MessageCircle className="h-3.5 w-3.5" />
                                                            Remind
                                                        </a>
                                                    )}
                                                    <Link
                                                        href={`/customers/${c.id}`}
                                                        className="rounded-lg border border-border px-2.5 py-1 font-medium text-foreground"
                                                    >
                                                        View
                                                    </Link>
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
                                            <th className="px-4 py-3 font-medium">Customer</th>
                                            <th className="px-4 py-3 font-medium">Orders</th>
                                            {canViewFinancials && (
                                                <th className="px-4 py-3 text-right font-medium">
                                                    Lifetime spend
                                                </th>
                                            )}
                                            <th className="px-4 py-3 text-right font-medium">
                                                Balance owed
                                            </th>
                                            <th className="px-4 py-3 font-medium">Last order</th>
                                            <th className="px-4 py-3 text-right font-medium">
                                                Action
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {data.customers.map((c) => {
                                            const reminderUrl =
                                                c.outstandingKobo > 0
                                                    ? buildWhatsAppUrl(
                                                        c.phone,
                                                        buildCustomerBalanceReminder({
                                                            businessName: vendor.businessName,
                                                            customerName: c.name,
                                                            outstandingKobo: c.outstandingKobo,
                                                            account: data.defaultCheckoutAccount,
                                                        }),
                                                    )
                                                    : null;

                                            return (
                                                <tr
                                                    key={c.id}
                                                    className="transition-colors hover:bg-muted/30"
                                                >
                                                    <td className="px-4 py-3">
                                                        <Link
                                                            href={`/customers/${c.id}`}
                                                            className="font-medium text-foreground hover:underline"
                                                        >
                                                            {c.name}
                                                        </Link>
                                                        <p className="text-xs text-muted-foreground">
                                                            {c.phone ||
                                                                (c.instagramHandle
                                                                    ? `@${c.instagramHandle}`
                                                                    : "—")}
                                                        </p>
                                                    </td>
                                                    <td className="px-4 py-3 text-xs font-medium text-foreground">
                                                        {c.orderCount}
                                                    </td>
                                                    {canViewFinancials && (
                                                        <td className="money px-4 py-3 text-right font-medium text-foreground">
                                                            {formatNaira(c.lifetimeSpendKobo ?? 0)}
                                                        </td>
                                                    )}
                                                    <td className="money px-4 py-3 text-right">
                                                        {c.outstandingKobo > 0 ? (
                                                            <span className="font-semibold text-rose-700">
                                                                {formatNaira(c.outstandingKobo)}
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">
                                                                Settled
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-xs text-muted-foreground">
                                                        {formatShortDate(c.lastOrderAt)}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="inline-flex items-center gap-1.5">
                                                            {reminderUrl && (
                                                                <a
                                                                    href={reminderUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                                                                >
                                                                    <MessageCircle className="h-3.5 w-3.5" />
                                                                    Remind
                                                                </a>
                                                            )}
                                                            <Link
                                                                href={`/customers/${c.id}`}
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
                </div>
            )}
        </div>
    );
}