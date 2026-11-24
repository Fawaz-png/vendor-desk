import { requireVendorPage } from "@/shared/auth/session";
import {
    FULFILLMENT_STATUSES,
    PAYMENT_STATUSES,
    type FulfillmentStatus,
    type PaymentStatus,
} from "@/modules/sales/constants";
import {
    getOrderFormOptions,
    getOrderInsights,
    getRecentRiders,
    listOrders,
    type OrderSortOption,
} from "@/modules/sales/queries";
import {
    OrdersWorkspace,
    type DateRangePreset,
} from "@/modules/sales/components/orders-workspace";
import { listPendingPaymentClaims } from "@/modules/sales/storefront-queries";
import { releaseExpiredReservations } from "@/modules/sales/storefront-service";

type OrdersPageProps = {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(val: string | string[] | undefined): string {
    return Array.isArray(val) ? (val[0] ?? "") : (val ?? "");
}

function isValidDateParam(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function resolveDateRange(
    preset: DateRangePreset,
    customFrom: string,
    customTo: string,
): { from?: Date; to?: Date } {
    if (preset === "custom") {
        const from = customFrom
            ? new Date(`${customFrom}T00:00:00+01:00`)
            : undefined;
        const toStart = customTo
            ? new Date(`${customTo}T00:00:00+01:00`)
            : undefined;
        const to = toStart
            ? new Date(toStart.getTime() + 24 * 60 * 60 * 1000 - 1)
            : undefined;
        if (from && to && from > to) return {};
        return { from, to };
    }

    if (preset === "all") return {};

    const lagosTodayIso = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());

    const startOfToday = new Date(`${lagosTodayIso}T00:00:00+01:00`);
    if (preset === "today") {
        return {
            from: startOfToday,
            to: new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1),
        };
    }

    const days = preset === "7d" ? 6 : 29;
    return {
        from: new Date(startOfToday.getTime() - days * 24 * 60 * 60 * 1000),
        to: new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000 - 1),
    };
}

const VALID_SORTS: readonly OrderSortOption[] = [
    "newest",
    "oldest",
    "highest_total",
    "highest_balance",
    "lowest_total",
    "lowest_balance",
    "customer_az",
    "customer_za",
];

const VALID_RANGES: readonly DateRangePreset[] = [
    "today",
    "7d",
    "30d",
    "all",
    "custom",
];

export default async function OrdersPage({ searchParams }: OrdersPageProps) {
    const { vendor, role } = await requireVendorPage();
    const params = await searchParams;

    const search = firstParam(params.q).trim();

    const rawFulfillment = firstParam(params.fulfillment);
    const fulfillment: FulfillmentStatus | "ALL" = (
        FULFILLMENT_STATUSES as readonly string[]
    ).includes(rawFulfillment)
        ? (rawFulfillment as FulfillmentStatus)
        : "ALL";

    const rawPayment = firstParam(params.payment);
    const payment: PaymentStatus | "ALL" = (
        PAYMENT_STATUSES as readonly string[]
    ).includes(rawPayment)
        ? (rawPayment as PaymentStatus)
        : "ALL";

    const rawRange = firstParam(params.range);
    const rawFrom = firstParam(params.from);
    const rawTo = firstParam(params.to);
    const fromDate = isValidDateParam(rawFrom) ? rawFrom : "";
    const toDate = isValidDateParam(rawTo) ? rawTo : "";
    const hasCustomDates = Boolean(fromDate || toDate);
    const range: DateRangePreset = hasCustomDates
        ? "custom"
        : (VALID_RANGES as readonly string[]).includes(rawRange)
            ? (rawRange as DateRangePreset)
            : "30d";

    const rawSort = firstParam(params.sort);
    const sort: OrderSortOption = (VALID_SORTS as readonly string[]).includes(
        rawSort,
    )
        ? (rawSort as OrderSortOption)
        : "newest";

    const { from, to } = resolveDateRange(range, fromDate, toDate);
    const rawPage = Number(firstParam(params.page));
    const page =
        Number.isSafeInteger(rawPage) && rawPage > 0
            ? Math.min(rawPage, 10_000)
            : 1;
    const queryCtx = { vendorId: vendor.id, role };

    await releaseExpiredReservations(vendor.id);

    const pageSize = 50;
    const [listData, formOptions, recentRiders, insights, pendingClaims] =
        await Promise.all([
            listOrders(queryCtx, {
                search: search || undefined,
                fulfillmentStatus: fulfillment,
                paymentStatus: payment,
                from,
                to,
                sort,
                limit: pageSize,
                offset: (page - 1) * pageSize,
            }),
            getOrderFormOptions(vendor.id),
            getRecentRiders(vendor.id),
            getOrderInsights(queryCtx, { from, to }),
            listPendingPaymentClaims(vendor.id),
        ]);

    return (
        <OrdersWorkspace
            vendor={{
                id: vendor.id,
                businessName: vendor.businessName,
                slug: vendor.slug,
                businessAddress: vendor.businessAddress,
                receiptFooterNote: vendor.receiptFooterNote,
                fulfillmentModes: vendor.fulfillmentModes,
            }}
            role={role}
            listData={listData}
            formOptions={formOptions}
            recentRiders={recentRiders}
            insights={insights}
            pendingClaims={pendingClaims}
            activeFilters={{
                search,
                fulfillment,
                payment,
                range,
                sort,
                from: fromDate,
                to: toDate,
                page,
            }}
        />
    );
}