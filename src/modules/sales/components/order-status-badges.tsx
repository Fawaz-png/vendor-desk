"use client";

import { cn } from "@/shared/lib/utils";
import type { FulfillmentStatus, PaymentStatus } from "../constants";

const FULFILLMENT_BADGE_MAP: Record<
    FulfillmentStatus,
    { label: string; className: string }
> = {
    UNFULFILLED: {
        label: "To pack",
        className: "border-amber-200 bg-amber-50 text-amber-800",
    },
    DISPATCHED: {
        label: "With rider",
        className: "border-sky-200 bg-sky-50 text-sky-800",
    },
    COMPLETED: {
        label: "Delivered",
        className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    },
    CANCELLED: {
        label: "Cancelled",
        className: "border-border bg-muted text-muted-foreground",
    },
};

const PAYMENT_BADGE_MAP: Record<
    PaymentStatus,
    { label: string; className: string }
> = {
    UNPAID: {
        label: "Unpaid",
        className: "border-rose-200 bg-rose-50 text-rose-700",
    },
    PART_PAID: {
        label: "Part-paid",
        className: "border-amber-200 bg-amber-50 text-amber-800",
    },
    PAID: {
        label: "Paid",
        className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    },
    PART_REFUNDED: {
        label: "Part-refunded",
        className: "border-purple-200 bg-purple-50 text-purple-700",
    },
    REFUNDED: {
        label: "Refunded",
        className: "border-border bg-muted text-muted-foreground",
    },
};

export function FulfillmentBadge({
    status,
    className,
}: {
    status: FulfillmentStatus;
    className?: string;
}) {
    const cfg = FULFILLMENT_BADGE_MAP[status];
    return (
        <span
            className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                cfg.className,
                className,
            )}
        >
            {cfg.label}
        </span>
    );
}

export function PaymentBadge({
    status,
    className,
}: {
    status: PaymentStatus;
    className?: string;
}) {
    const cfg = PAYMENT_BADGE_MAP[status];
    return (
        <span
            className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                cfg.className,
                className,
            )}
        >
            {cfg.label}
        </span>
    );
}