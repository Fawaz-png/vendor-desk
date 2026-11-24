"use client";

import { formatNaira } from "@/shared/lib/money";
import type { getOrderInsights } from "../queries";
import { FulfillmentBadge } from "./order-status-badges";
import type { FulfillmentStatus } from "../constants";

export type OrderInsightsData = NonNullable<
    Awaited<ReturnType<typeof getOrderInsights>>
>;

function formatShortDay(isoDay: string) {
    const date = new Date(`${isoDay}T12:00:00+01:00`);
    return new Intl.DateTimeFormat("en-NG", {
        day: "numeric",
        month: "short",
    }).format(date);
}

export function OrdersInsightsPanel({
    insights,
    periodLabel,
}: {
    insights: OrderInsightsData;
    periodLabel: string;
}) {
    const { summary, dailyTrend, statusBreakdown, channelBreakdown } = insights;
    const maxSales = Math.max(1, ...dailyTrend.map((d) => d.salesKobo));
    const totalStatusCount = Math.max(
        1,
        statusBreakdown.reduce((sum, s) => sum + s.count, 0),
    );
    const totalChannelSales = Math.max(
        1,
        channelBreakdown.reduce((sum, c) => sum + c.salesKobo, 0),
    );

    return (
        <div className="space-y-5">
            {/* Top KPI row */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs text-muted-foreground">Total sales ({periodLabel})</p>
                    <p className="money mt-1 text-lg font-semibold text-foreground">
                        {formatNaira(summary.totalSalesKobo)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {summary.validOrderCount} active order
                        {summary.validOrderCount === 1 ? "" : "s"}
                    </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs text-muted-foreground">Money collected</p>
                    <p className="money mt-1 text-lg font-semibold text-emerald-700">
                        {formatNaira(summary.totalCollectedKobo)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {summary.totalRefundedKobo > 0
                            ? `${formatNaira(summary.totalRefundedKobo)} refunded`
                            : "No refunds in period"}
                    </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs text-muted-foreground">Balance still owed</p>
                    <p className="money mt-1 text-lg font-semibold text-amber-700">
                        {formatNaira(summary.outstandingKobo)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Unpaid & part-paid orders
                    </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs text-muted-foreground">Average order value</p>
                    <p className="money mt-1 text-lg font-semibold text-foreground">
                        {formatNaira(summary.averageOrderValueKobo)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {summary.cancelledCount} cancelled
                    </p>
                </div>
            </div>

            {/* Daily Sales Trend Chart */}
            <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                        <h3 className="text-sm font-semibold text-foreground">
                            Daily sales trend
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Total order value per day ({periodLabel})
                        </p>
                    </div>
                    <span className="text-xs text-muted-foreground">
                        {dailyTrend.length} active day{dailyTrend.length === 1 ? "" : "s"}
                    </span>
                </div>

                {dailyTrend.length === 0 ? (
                    <p className="py-10 text-center text-xs text-muted-foreground">
                        No orders recorded in this period yet.
                    </p>
                ) : (
                    <div className="overflow-x-auto pb-2">
                        <div className="flex h-44 min-w-[320px] items-end gap-2 pt-6">
                            {dailyTrend.slice(-14).map((point) => {
                                const heightPct = Math.max(
                                    6,
                                    Math.round((point.salesKobo / maxSales) * 100),
                                );
                                return (
                                    <div
                                        key={point.day}
                                        className="group flex flex-1 flex-col items-center gap-1.5"
                                        title={`${formatShortDay(point.day)}: ${formatNaira(point.salesKobo)} (${point.orderCount} orders)`}
                                    >
                                        <span className="text-[10px] font-medium text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                                            {point.orderCount}
                                        </span>
                                        <div className="flex h-28 w-full max-w-[36px] items-end rounded-md bg-muted/50 p-0.5">
                                            <div
                                                className="w-full rounded-sm bg-foreground transition-all group-hover:bg-foreground/80"
                                                style={{ height: `${heightPct}%` }}
                                            />
                                        </div>
                                        <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                                            {formatShortDay(point.day)}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {/* Status + Channel Breakdown */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
                    <h3 className="text-sm font-semibold text-foreground">
                        Order status mix
                    </h3>
                    <p className="mb-4 text-xs text-muted-foreground">
                        How orders are moving through fulfillment
                    </p>

                    {statusBreakdown.length === 0 ? (
                        <p className="py-6 text-center text-xs text-muted-foreground">
                            No order data yet.
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {statusBreakdown.map((row) => {
                                const pct = Math.round((row.count / totalStatusCount) * 100);
                                return (
                                    <div key={row.status} className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                            <FulfillmentBadge
                                                status={row.status as FulfillmentStatus}
                                            />
                                            <span className="font-medium text-foreground">
                                                {row.count} ({pct}%)
                                            </span>
                                        </div>
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                            <div
                                                className="h-full rounded-full bg-foreground/80"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
                    <h3 className="text-sm font-semibold text-foreground">
                        Where orders come from
                    </h3>
                    <p className="mb-4 text-xs text-muted-foreground">
                        Sales grouped by channel
                    </p>

                    {channelBreakdown.length === 0 ? (
                        <p className="py-6 text-center text-xs text-muted-foreground">
                            No sales in this period.
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {channelBreakdown.map((ch) => {
                                const pct = Math.round((ch.salesKobo / totalChannelSales) * 100);
                                return (
                                    <div key={ch.channelName} className="space-y-1">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-medium text-foreground">
                                                {ch.channelName}
                                            </span>
                                            <span className="money text-muted-foreground">
                                                {formatNaira(ch.salesKobo)} · {ch.orderCount}
                                            </span>
                                        </div>
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                            <div
                                                className="h-full rounded-full bg-emerald-600/80"
                                                style={{ width: `${Math.max(4, pct)}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}