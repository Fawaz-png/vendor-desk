"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    AlertTriangle,
    ArrowLeft,
    Bike,
    Check,
    CheckCircle2,
    Copy,
    Edit3,
    MessageCircle,
    Phone,
    Printer,
    RotateCcw,
    Truck,
    Wallet,
    XCircle,
} from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { NairaInput } from "@/shared/components/naira-input";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import {
    cancelOrderAction,
    refundOrderPaymentAction,
    updateFulfillmentStatusAction,
} from "../actions";
import {
    FULFILLMENT_MODE_LABELS,
    PAYMENT_METHOD_LABELS,
    PAYMENT_METHODS,
    type PaymentMethod,
} from "../constants";
import {
    buildBuyerRiderDetailsMessage,
    buildPaymentReminderMessage,
    buildRiderDispatchMessage,
    buildWhatsAppReceiptMessage,
    buildWhatsAppUrl,
} from "../lib/whatsapp-messages";
import type { OrderFormOptionsData, RecentRidersData } from "./orders-workspace";
import { AssignDispatchSheet } from "./assign-dispatch-sheet";
import { EditOrderSheet } from "./edit-order-sheet";
import { FulfillmentBadge, PaymentBadge } from "./order-status-badges";
import { RecordPaymentSheet } from "./record-payment-sheet";
import {
    ReceiptPrintSheet,
    type OrderDetailData,
} from "./receipt-print-sheet";

type OrderDetailWorkspaceProps = {
    detail: OrderDetailData;
    role: "OWNER" | "STAFF" | "ACCOUNTANT";
    enabledFulfillmentModes: string[];
    formOptions: OrderFormOptionsData;
    recentRiders: RecentRidersData;
};

function formatDateTime(date: Date | string) {
    return new Intl.DateTimeFormat("en-NG", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Lagos",
    }).format(new Date(date));
}

function formatDateOnly(date: Date | string) {
    return new Intl.DateTimeFormat("en-NG", {
        dateStyle: "medium",
        timeZone: "Africa/Lagos",
    }).format(new Date(date));
}

export function OrderDetailWorkspace({
    detail,
    role,
    enabledFulfillmentModes,
    formOptions,
    recentRiders,
}: OrderDetailWorkspaceProps) {
    const router = useRouter();
    const { order, customer, vendor, items, payments, salesChannel, profitSummary } =
        detail;

    const canMutate = role === "OWNER" || role === "STAFF";
    const isOwner = role === "OWNER";
    const isCancelled = order.fulfillmentStatus === "CANCELLED";
    const isUnfulfilled = order.fulfillmentStatus === "UNFULFILLED";
    const isDispatched = order.fulfillmentStatus === "DISPATCHED";

    // Sheet toggles
    const [editOpen, setEditOpen] = useState(false);
    const [dispatchOpen, setDispatchOpen] = useState(false);
    const [paymentOpen, setPaymentOpen] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [refundOpen, setRefundOpen] = useState(false);

    // Quick action states
    const [deliverBusy, setDeliverBusy] = useState(false);
    const [copiedRider, setCopiedRider] = useState(false);

    // Cancel sheet state
    const [cancelReason, setCancelReason] = useState("");
    const [cancelWithRefund, setCancelWithRefund] = useState(false);
    const [cancelRefundKobo, setCancelRefundKobo] = useState<number | null>(
        order.refundableKobo > 0 ? order.refundableKobo : null,
    );
    const [cancelRefundAccountId, setCancelRefundAccountId] = useState(
        formOptions.accounts[0]?.id ?? "",
    );
    const [cancelRefundMethod, setCancelRefundMethod] =
        useState<PaymentMethod>("BANK_TRANSFER");
    const [cancelBusy, setCancelBusy] = useState(false);

    // Standalone refund sheet state
    const [refundAmountKobo, setRefundAmountKobo] = useState<number | null>(
        order.refundableKobo > 0 ? order.refundableKobo : null,
    );
    const [refundAccountId, setRefundAccountId] = useState(
        formOptions.accounts[0]?.id ?? "",
    );
    const [refundMethod, setRefundMethod] =
        useState<PaymentMethod>("BANK_TRANSFER");
    const [refundReference, setRefundReference] = useState("");
    const [refundNote, setRefundNote] = useState("");
    const [refundBusy, setRefundBusy] = useState(false);

    const defaultAccount = useMemo(
        () =>
            formOptions.accounts.find((a) => a.isDefaultCheckout) ??
            formOptions.accounts[0] ??
            null,
        [formOptions.accounts],
    );

    const receiptMessage = useMemo(
        () =>
            buildWhatsAppReceiptMessage({
                businessName: vendor.businessName,
                orderCode: order.orderCode,
                customerName: customer.name,
                orderedAt: order.orderedAt,
                items,
                subtotalKobo: order.subtotalKobo,
                discountKobo: order.discountKobo,
                deliveryFeeKobo: order.deliveryFeeKobo,
                totalKobo: order.totalKobo,
                amountPaidKobo: order.amountPaidKobo,
                paymentStatus: order.paymentStatus,
                fulfillmentMode: order.fulfillmentMode,
                riderFeeKobo: order.riderFeeKobo,
                receiptFooterNote: vendor.receiptFooterNote,
            }),
        [vendor, order, customer, items],
    );

    const reminderMessage = useMemo(
        () =>
            buildPaymentReminderMessage({
                businessName: vendor.businessName,
                orderCode: order.orderCode,
                customerName: customer.name,
                totalKobo: order.totalKobo,
                amountPaidKobo: order.amountPaidKobo,
                balanceDueKobo: order.balanceDueKobo,
                accountDetails: defaultAccount
                    ? {
                        bankName: defaultAccount.bankName,
                        accountNumber: defaultAccount.accountNumber,
                        accountName: vendor.businessName,
                    }
                    : null,
            }),
        [vendor, order, customer, defaultAccount],
    );

    const riderDispatchMessage = useMemo(
        () =>
            buildRiderDispatchMessage({
                orderCode: order.orderCode,
                vendorName: vendor.businessName,
                pickupAddress: vendor.businessAddress,
                customerName: customer.name,
                customerPhone: customer.phone,
                deliveryAddress: order.deliveryAddress,
                deliveryZoneName: order.deliveryZoneName,
                fulfillmentMode: order.fulfillmentMode,
                riderFeeKobo: order.riderFeeKobo,
                items,
            }),
        [vendor, order, customer, items],
    );

    const buyerRiderMessage = useMemo(
        () =>
            buildBuyerRiderDetailsMessage({
                businessName: vendor.businessName,
                orderCode: order.orderCode,
                customerName: customer.name,
                riderName: order.riderName,
                riderPhone: order.riderPhone,
                riderFeeKobo: order.riderFeeKobo,
                deliveryFeeKobo: order.deliveryFeeKobo,
                balanceDueKobo: order.balanceDueKobo,
                estimatedDeliveryNote: order.estimatedDeliveryNote,
            }),
        [vendor, order, customer],
    );

    async function handleMarkDelivered() {
        if (deliverBusy) return;
        setDeliverBusy(true);
        const res = await updateFulfillmentStatusAction({
            orderId: order.id,
            fulfillmentStatus: "COMPLETED",
        });
        setDeliverBusy(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }
        toast.success(`${order.orderCode} marked Delivered`);
        router.refresh();
    }

    async function handleCopyForRider() {
        await navigator.clipboard.writeText(riderDispatchMessage);
        setCopiedRider(true);
        toast.success("Dispatch details copied for rider");
        setTimeout(() => setCopiedRider(false), 2500);
    }

    async function handleCancelSubmit() {
        if (cancelBusy) return;
        if (cancelReason.trim().length < 2) {
            toast.error("Provide a short reason for cancelling this order.");
            return;
        }
        if (cancelWithRefund) {
            if (!cancelRefundKobo || cancelRefundKobo <= 0) {
                toast.error("Enter the refund amount.");
                return;
            }
            if (cancelRefundKobo > order.refundableKobo) {
                toast.error("Refund cannot exceed the amount paid.");
                return;
            }
            if (!cancelRefundAccountId) {
                toast.error("Select the account used for the refund.");
                return;
            }
        }

        setCancelBusy(true);
        const res = await cancelOrderAction({
            orderId: order.id,
            cancelReason: cancelReason.trim(),
            refund: cancelWithRefund
                ? {
                    accountId: cancelRefundAccountId,
                    amountKobo: cancelRefundKobo!,
                    paymentMethod: cancelRefundMethod,
                }
                : null,
        });
        setCancelBusy(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        toast.success(`Order ${order.orderCode} cancelled`);
        setCancelOpen(false);
        setCancelReason("");
        setCancelWithRefund(false);
        router.refresh();
    }

    async function handleRefundSubmit() {
        if (refundBusy) return;
        if (!refundAmountKobo || refundAmountKobo <= 0) {
            toast.error("Enter the refund amount.");
            return;
        }
        if (refundAmountKobo > order.refundableKobo) {
            toast.error("Refund cannot exceed the refundable balance.");
            return;
        }
        if (!refundAccountId) {
            toast.error("Select the account used for the refund.");
            return;
        }

        setRefundBusy(true);
        const res = await refundOrderPaymentAction({
            orderId: order.id,
            accountId: refundAccountId,
            amountKobo: refundAmountKobo,
            paymentMethod: refundMethod,
            reference: refundReference.trim() || null,
            note: refundNote.trim() || null,
        });
        setRefundBusy(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        toast.success(`Refunded ${formatNaira(refundAmountKobo)} on ${order.orderCode}`);
        setRefundOpen(false);
        setRefundReference("");
        setRefundNote("");
        router.refresh();
    } return (
        <>
            <div className="no-print space-y-5">
                {/* Top Back + Actions Header */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1.5">
                        <Link
                            href="/orders"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to Orders
                        </Link>

                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="font-mono text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                                {order.orderCode}
                            </h1>
                            <FulfillmentBadge status={order.fulfillmentStatus} />
                            <PaymentBadge status={order.paymentStatus} />
                        </div>

                        <p className="text-xs text-muted-foreground">
                            Placed {formatDateTime(order.orderedAt)}
                            {salesChannel ? ` · via ${salesChannel.name}` : ""}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {canMutate && isUnfulfilled && (
                            <button
                                type="button"
                                onClick={() => setDispatchOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-2 text-xs font-semibold text-background hover:opacity-90"
                            >
                                <Bike className="h-3.5 w-3.5" />
                                Assign Rider / Dispatch
                            </button>
                        )}

                        {canMutate && isDispatched && (
                            <button
                                type="button"
                                disabled={deliverBusy}
                                onClick={handleMarkDelivered}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {deliverBusy ? "Updating..." : "Mark Delivered"}
                            </button>
                        )}

                        {canMutate && isUnfulfilled && (
                            <button
                                type="button"
                                onClick={() => setEditOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                            >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit
                            </button>
                        )}

                        <a
                            href={buildWhatsAppUrl(customer.phone, receiptMessage)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp Receipt
                        </a>

                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                        >
                            <Printer className="h-3.5 w-3.5" />
                            Print / PDF
                        </button>
                    </div>
                </div>

                {/* Cancelled Banner */}
                {isCancelled && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-900">
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                        <div>
                            <p className="font-semibold">This order was cancelled</p>
                            {order.cancelReason && (
                                <p className="mt-0.5 text-rose-800">
                                    Reason: {order.cancelReason}
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {/* Main 2-Column Layout */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                    {/* Left Column (2/3): Items + Payments */}
                    <div className="space-y-5 lg:col-span-2">
                        {/* Items Card */}
                        <section className="rounded-xl border border-border bg-card">
                            <div className="flex items-center justify-between border-b border-border px-4 py-3">
                                <h2 className="text-sm font-semibold text-foreground">
                                    Items ({items.reduce((s, i) => s + i.quantity, 0)})
                                </h2>
                                {canMutate && isUnfulfilled && (
                                    <button
                                        type="button"
                                        onClick={() => setEditOpen(true)}
                                        className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                                    >
                                        Edit items
                                    </button>
                                )}
                            </div>

                            <div className="divide-y divide-border">
                                {items.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex items-start justify-between gap-3 px-4 py-3"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-sm font-medium text-foreground">
                                                {item.itemNameSnapshot}
                                                {item.variantLabelSnapshot &&
                                                    item.variantLabelSnapshot !== "Default" && (
                                                        <span className="font-normal text-muted-foreground">
                                                            {" "}
                                                            · {item.variantLabelSnapshot}
                                                        </span>
                                                    )}
                                            </p>
                                            <p className="mt-0.5 text-xs text-muted-foreground">
                                                {item.quantity}
                                                {item.unitLabelSnapshot ? ` ${item.unitLabelSnapshot}` : ""} ×{" "}
                                                <span className="money">
                                                    {formatNaira(item.unitPriceKobo)}
                                                </span>
                                                {item.discountKobo > 0 && (
                                                    <span className="text-emerald-700">
                                                        {" "}
                                                        (−{formatNaira(item.discountKobo)} off)
                                                    </span>
                                                )}
                                            </p>
                                        </div>
                                        <p className="money shrink-0 text-sm font-semibold text-foreground">
                                            {formatNaira(item.lineTotalKobo)}
                                        </p>
                                    </div>
                                ))}
                            </div>

                            {/* Totals Breakdown */}
                            <div className="space-y-1.5 border-t border-border bg-muted/25 px-4 py-3.5 text-xs">
                                <div className="flex justify-between text-muted-foreground">
                                    <span>Items subtotal</span>
                                    <span className="money">{formatNaira(order.subtotalKobo)}</span>
                                </div>
                                {order.discountKobo > 0 && (
                                    <div className="flex justify-between text-emerald-700">
                                        <span>
                                            Discount
                                            {order.discountCodeSnapshot
                                                ? ` (${order.discountCodeSnapshot})`
                                                : ""}
                                        </span>
                                        <span className="money">
                                            −{formatNaira(order.discountKobo)}
                                        </span>
                                    </div>
                                )}
                                {order.deliveryFeeKobo > 0 && (
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>Delivery fee</span>
                                        <span className="money">
                                            {formatNaira(order.deliveryFeeKobo)}
                                        </span>
                                    </div>
                                )}
                                {order.taxKobo > 0 && (
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>Tax</span>
                                        <span className="money">{formatNaira(order.taxKobo)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                                    <span>Order total</span>
                                    <span className="money">{formatNaira(order.totalKobo)}</span>
                                </div>
                            </div>
                        </section>

                        {/* Money & Payment History Card */}
                        <section className="rounded-xl border border-border bg-card">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
                                <div>
                                    <h2 className="text-sm font-semibold text-foreground">
                                        Payments
                                    </h2>
                                    <p className="text-xs text-muted-foreground">
                                        Paid{" "}
                                        <span className="money font-medium text-foreground">
                                            {formatNaira(order.amountPaidKobo)}
                                        </span>
                                        {order.amountRefundedKobo > 0 && (
                                            <>
                                                {" "}
                                                · Refunded{" "}
                                                <span className="money font-medium text-foreground">
                                                    {formatNaira(order.amountRefundedKobo)}
                                                </span>
                                            </>
                                        )}
                                        {order.balanceDueKobo > 0 && !isCancelled && (
                                            <>
                                                {" "}
                                                ·{" "}
                                                <span className="money font-semibold text-rose-700">
                                                    Owes {formatNaira(order.balanceDueKobo)}
                                                </span>
                                            </>
                                        )}
                                    </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    {order.balanceDueKobo > 0 && !isCancelled && (
                                        <a
                                            href={buildWhatsAppUrl(customer.phone, reminderMessage)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                                        >
                                            <MessageCircle className="h-3.5 w-3.5" />
                                            Send Reminder
                                        </a>
                                    )}
                                    {canMutate && order.balanceDueKobo > 0 && !isCancelled && (
                                        <button
                                            type="button"
                                            onClick={() => setPaymentOpen(true)}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90"
                                        >
                                            <Wallet className="h-3.5 w-3.5" />
                                            Record Payment
                                        </button>
                                    )}
                                </div>
                            </div>

                            {payments.length === 0 ? (
                                <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                                    No payments recorded on this order yet.
                                </p>
                            ) : (
                                <div className="divide-y divide-border">
                                    {payments.map((p) => {
                                        const isRefund = p.entryType === "ORDER_REFUND";
                                        const methodLabel = p.paymentMethod
                                            ? (PAYMENT_METHOD_LABELS[p.paymentMethod as PaymentMethod] ??
                                                p.paymentMethod)
                                            : "Payment";
                                        return (
                                            <div
                                                key={p.id}
                                                className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                                            >
                                                <div className="min-w-0">
                                                    <p className="font-medium text-foreground">
                                                        {isRefund ? "Refund" : "Payment"} · {methodLabel}
                                                        <span className="font-normal text-muted-foreground">
                                                            {" "}
                                                            ({p.accountName})
                                                        </span>
                                                    </p>
                                                    <p className="mt-0.5 text-muted-foreground">
                                                        {formatDateTime(p.occurredAt)}
                                                        {p.reference ? ` · Ref: ${p.reference}` : ""}
                                                        {p.note ? ` · ${p.note}` : ""}
                                                    </p>
                                                </div>
                                                <span
                                                    className={cn(
                                                        "money shrink-0 text-sm font-semibold",
                                                        isRefund ? "text-rose-700" : "text-emerald-700",
                                                    )}
                                                >
                                                    {isRefund ? "−" : "+"}
                                                    {formatNaira(p.amountKobo)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                    </div>

                    {/* Right Column (1/3): Customer, Delivery/Rider, Profit, Notes, Danger Zone */}
                    <div className="space-y-5">
                        {/* Customer & Delivery Card */}
                        <section className="space-y-3.5 rounded-xl border border-border bg-card p-4">
                            <div>
                                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Customer
                                </h2>
                                <p className="mt-1.5 text-sm font-semibold text-foreground">
                                    {customer.name}
                                </p>
                                <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                                    {customer.phone && (
                                        <a
                                            href={`tel:${customer.phone}`}
                                            className="inline-flex items-center gap-1 text-foreground hover:underline"
                                        >
                                            <Phone className="h-3 w-3" />
                                            {customer.phone}
                                        </a>
                                    )}
                                    {customer.instagramHandle && (
                                        <p>IG: @{customer.instagramHandle}</p>
                                    )}
                                    {customer.email && <p>{customer.email}</p>}
                                </div>
                            </div>

                            <div className="border-t border-border pt-3">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                        Delivery & Rider
                                    </h2>
                                    {canMutate && !isCancelled && (
                                        <button
                                            type="button"
                                            onClick={() => setDispatchOpen(true)}
                                            className="text-xs font-medium text-foreground hover:underline"
                                        >
                                            {order.riderName || order.riderPhone
                                                ? "Update rider"
                                                : "Assign rider"}
                                        </button>
                                    )}
                                </div>

                                <p className="mt-1.5 text-xs font-medium text-foreground">
                                    {FULFILLMENT_MODE_LABELS[order.fulfillmentMode]}
                                </p>
                                {order.deliveryZoneName && (
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        Zone: {order.deliveryZoneName}
                                    </p>
                                )}
                                {order.deliveryAddress && (
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        {order.deliveryAddress}
                                    </p>
                                )}

                                {(order.riderName ||
                                    order.riderPhone ||
                                    order.riderFeeKobo != null ||
                                    order.estimatedDeliveryNote) && (
                                        <div className="mt-2.5 space-y-1 rounded-lg border border-border bg-muted/40 p-2.5 text-xs">
                                            {(order.riderName || order.riderPhone) && (
                                                <p className="font-medium text-foreground">
                                                    Rider: {order.riderName || "Dispatch"}{" "}
                                                    {order.riderPhone && (
                                                        <a
                                                            href={`tel:${order.riderPhone}`}
                                                            className="font-normal underline"
                                                        >
                                                            ({order.riderPhone})
                                                        </a>
                                                    )}
                                                </p>
                                            )}
                                            {order.riderFeeKobo != null && order.riderFeeKobo > 0 && (
                                                <p className="text-muted-foreground">
                                                    Rider fee:{" "}
                                                    <span className="money font-medium text-foreground">
                                                        {formatNaira(order.riderFeeKobo)}
                                                    </span>{" "}
                                                    (buyer pays rider)
                                                </p>
                                            )}
                                            {order.estimatedDeliveryNote && (
                                                <p className="text-muted-foreground">
                                                    ETA: {order.estimatedDeliveryNote}
                                                </p>
                                            )}
                                        </div>
                                    )}

                                <div className="mt-3 grid gap-2">
                                    <button
                                        type="button"
                                        onClick={handleCopyForRider}
                                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                                    >
                                        {copiedRider ? (
                                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                                        ) : (
                                            <Truck className="h-3.5 w-3.5" />
                                        )}
                                        {copiedRider ? "Copied for Rider" : "Copy for Dispatch Rider"}
                                    </button>

                                    {(order.riderName || order.riderPhone) && (
                                        <a
                                            href={buildWhatsAppUrl(customer.phone, buyerRiderMessage)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                                        >
                                            <MessageCircle className="h-3.5 w-3.5" />
                                            Send Rider Details to Buyer
                                        </a>
                                    )}
                                </div>
                            </div>
                        </section>

                        {/* Honest Profit Card (OWNER / ACCOUNTANT only) */}
                        {profitSummary && (
                            <section className="rounded-xl border border-border bg-card p-4">
                                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Estimated Profit
                                </h2>
                                {profitSummary.estimatedProfitKobo !== null ? (
                                    <div className="mt-2 space-y-1.5 text-xs">
                                        <p
                                            className={cn(
                                                "money text-xl font-bold",
                                                profitSummary.estimatedProfitKobo >= 0
                                                    ? "text-emerald-700"
                                                    : "text-rose-700",
                                            )}
                                        >
                                            {formatNaira(profitSummary.estimatedProfitKobo)}
                                        </p>
                                        {profitSummary.totalCogsKobo !== null && (
                                            <p className="text-muted-foreground">
                                                Item cost:{" "}
                                                <span className="money">
                                                    {formatNaira(profitSummary.totalCogsKobo)}
                                                </span>
                                            </p>
                                        )}
                                        {profitSummary.missingCostItemCount > 0 && (
                                            <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">
                                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                                                <span>
                                                    {profitSummary.missingCostItemCount} item
                                                    {profitSummary.missingCostItemCount === 1 ? " has" : "s have"}{" "}
                                                    no cost price set and{" "}
                                                    {profitSummary.missingCostItemCount === 1 ? "is" : "are"}{" "}
                                                    excluded from this estimate.
                                                </span>
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        Add cost prices to these products to see profit estimates.
                                    </p>
                                )}
                            </section>
                        )}

                        {/* Notes & Due Date */}
                        {(order.notes || order.paymentDueDate) && (
                            <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-xs">
                                <h2 className="font-semibold uppercase tracking-wider text-muted-foreground">
                                    Notes
                                </h2>
                                {order.paymentDueDate && (
                                    <p className="text-amber-800">
                                        Balance due by:{" "}
                                        <strong>{formatDateOnly(order.paymentDueDate)}</strong>
                                    </p>
                                )}
                                {order.notes && (
                                    <p className="whitespace-pre-wrap text-foreground">
                                        {order.notes}
                                    </p>
                                )}
                            </section>
                        )}

                        {/* Owner-Only Actions */}
                        {isOwner && (!isCancelled || order.refundableKobo > 0) && (
                            <section className="space-y-2 rounded-xl border border-border bg-card p-4">
                                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Owner Actions
                                </h2>
                                <div className="grid gap-2">
                                    {order.refundableKobo > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setRefundAmountKobo(order.refundableKobo);
                                                setRefundOpen(true);
                                            }}
                                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                                        >
                                            <RotateCcw className="h-3.5 w-3.5" />
                                            Issue Refund ({formatNaira(order.refundableKobo)} max)
                                        </button>
                                    )}

                                    {!isCancelled && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setCancelRefundKobo(
                                                    order.refundableKobo > 0 ? order.refundableKobo : null,
                                                );
                                                setCancelOpen(true);
                                            }}
                                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
                                        >
                                            <XCircle className="h-3.5 w-3.5" />
                                            Cancel Order
                                        </button>
                                    )}
                                </div>
                            </section>
                        )}
                    </div>
                </div>
            </div>

            {/* Printable Receipt (hidden on screen, shown on print) */}
            <ReceiptPrintSheet detail={detail} />

            {/* Sheets */}
            {canMutate && isUnfulfilled && (
                <EditOrderSheet
                    open={editOpen}
                    onClose={() => setEditOpen(false)}
                    order={{
                        id: order.id,
                        orderCode: order.orderCode,
                        customerName: customer.name,
                        fulfillmentMode: order.fulfillmentMode,
                        discountKobo: order.discountKobo,
                        taxKobo: order.taxKobo,
                        deliveryFeeKobo: order.deliveryFeeKobo,
                        deliveryZoneName: order.deliveryZoneName,
                        deliveryAddress: order.deliveryAddress,
                        amountPaidKobo: order.amountPaidKobo,
                        notes: order.notes,
                        items,
                    }}
                    enabledFulfillmentModes={enabledFulfillmentModes}
                    options={formOptions}
                    onSuccess={() => router.refresh()}
                />
            )}

            {canMutate && !isCancelled && (
                <AssignDispatchSheet
                    open={dispatchOpen}
                    onClose={() => setDispatchOpen(false)}
                    order={{
                        id: order.id,
                        orderCode: order.orderCode,
                        customerName: customer.name,
                        customerPhone: customer.phone,
                        fulfillmentMode: order.fulfillmentMode,
                        deliveryFeeKobo: order.deliveryFeeKobo,
                        riderFeeKobo: order.riderFeeKobo,
                        riderName: order.riderName,
                        riderPhone: order.riderPhone,
                        estimatedDeliveryNote: order.estimatedDeliveryNote,
                        totalKobo: order.totalKobo,
                        amountPaidKobo: order.amountPaidKobo,
                        isUnfulfilled,
                    }}
                    businessName={vendor.businessName}
                    recentRiders={recentRiders}
                    accounts={formOptions.accounts}
                    onSuccess={() => router.refresh()}
                />
            )}

            {canMutate && order.balanceDueKobo > 0 && !isCancelled && (
                <RecordPaymentSheet
                    open={paymentOpen}
                    onClose={() => setPaymentOpen(false)}
                    order={{
                        id: order.id,
                        orderCode: order.orderCode,
                        customerName: customer.name,
                        totalKobo: order.totalKobo,
                        amountPaidKobo: order.amountPaidKobo,
                        balanceDueKobo: order.balanceDueKobo,
                    }}
                    accounts={formOptions.accounts}
                    onSuccess={() => router.refresh()}
                />
            )}

            {/* Owner Cancel Order Sheet */}
            {isOwner && !isCancelled && (
                <SlideOverSheet
                    open={cancelOpen}
                    onClose={() => setCancelOpen(false)}
                    title={`Cancel ${order.orderCode}`}
                    subtitle="Stock will be released or restored automatically"
                    width="md"
                    footer={
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setCancelOpen(false)}
                                disabled={cancelBusy}
                                className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium"
                            >
                                Keep Order
                            </button>
                            <button
                                type="button"
                                onClick={handleCancelSubmit}
                                disabled={cancelBusy || cancelReason.trim().length < 2}
                                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                                {cancelBusy ? "Cancelling..." : "Confirm Cancel"}
                            </button>
                        </div>
                    }
                >
                    <div className="space-y-4">
                        <div className="space-y-1.5">
                            <label className="text-xs font-medium text-foreground">
                                Reason for cancelling *
                            </label>
                            <textarea
                                rows={3}
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                placeholder="e.g. Customer changed mind, out of stock, duplicate order..."
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        </div>

                        {order.refundableKobo > 0 && formOptions.accounts.length > 0 && (
                            <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
                                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                                    <input
                                        type="checkbox"
                                        checked={cancelWithRefund}
                                        onChange={(e) => setCancelWithRefund(e.target.checked)}
                                        className="h-4 w-4 rounded border-input"
                                    />
                                    Record refund now (up to {formatNaira(order.refundableKobo)})
                                </label>

                                {cancelWithRefund && (
                                    <div className="space-y-2.5">
                                        <NairaInput
                                            valueKobo={cancelRefundKobo}
                                            onChangeKobo={setCancelRefundKobo}
                                            placeholder="Refund amount"
                                        />
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            <select
                                                value={cancelRefundAccountId}
                                                onChange={(e) =>
                                                    setCancelRefundAccountId(e.target.value)
                                                }
                                                className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
                                            >
                                                {formOptions.accounts.map((acc) => (
                                                    <option key={acc.id} value={acc.id}>
                                                        {acc.name}
                                                    </option>
                                                ))}
                                            </select>
                                            <select
                                                value={cancelRefundMethod}
                                                onChange={(e) =>
                                                    setCancelRefundMethod(e.target.value as PaymentMethod)
                                                }
                                                className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
                                            >
                                                {PAYMENT_METHODS.map((m) => (
                                                    <option key={m} value={m}>
                                                        {PAYMENT_METHOD_LABELS[m]}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </SlideOverSheet>
            )}

            {/* Owner Standalone Refund Sheet */}
            {isOwner && order.refundableKobo > 0 && (
                <SlideOverSheet
                    open={refundOpen}
                    onClose={() => setRefundOpen(false)}
                    title={`Issue Refund · ${order.orderCode}`}
                    subtitle={`Maximum refundable: ${formatNaira(order.refundableKobo)}`}
                    width="md"
                    footer={
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setRefundOpen(false)}
                                disabled={refundBusy}
                                className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleRefundSubmit}
                                disabled={refundBusy || !refundAmountKobo || refundAmountKobo <= 0}
                                className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
                            >
                                {refundBusy ? "Saving..." : "Save Refund"}
                            </button>
                        </div>
                    }
                >
                    <div className="space-y-4">
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-foreground">
                                Refund amount
                            </label>
                            <NairaInput
                                valueKobo={refundAmountKobo}
                                onChangeKobo={setRefundAmountKobo}
                                autoFocus
                            />
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-foreground">
                                    Refunded from account
                                </label>
                                <select
                                    value={refundAccountId}
                                    onChange={(e) => setRefundAccountId(e.target.value)}
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                >
                                    {formOptions.accounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>
                                            {acc.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-foreground">
                                    Method
                                </label>
                                <select
                                    value={refundMethod}
                                    onChange={(e) =>
                                        setRefundMethod(e.target.value as PaymentMethod)
                                    }
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                >
                                    {PAYMENT_METHODS.map((m) => (
                                        <option key={m} value={m}>
                                            {PAYMENT_METHOD_LABELS[m]}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <input
                            type="text"
                            value={refundReference}
                            onChange={(e) => setRefundReference(e.target.value)}
                            placeholder="Transfer reference (optional)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                        <input
                            type="text"
                            value={refundNote}
                            onChange={(e) => setRefundNote(e.target.value)}
                            placeholder="Note (e.g. Returned 1 damaged bottle)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                    </div>
                </SlideOverSheet>
            )}
        </>
    );
}