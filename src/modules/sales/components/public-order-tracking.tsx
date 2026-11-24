"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    AlertCircle,
    ArrowLeft,
    Bike,
    Check,
    CheckCircle2,
    Clock,
    Copy,
    Landmark,
    MessageCircle,
    Package,
    Phone,
    Share2,
    Upload,
    XCircle,
} from "lucide-react";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import { FULFILLMENT_MODE_LABELS } from "../constants";
import { buildWhatsAppUrl } from "../lib/whatsapp-messages";
import {
    confirmCustomerDeliveryAction,
    submitStorefrontPaymentProofAction,
} from "../storefront-actions";
import type { getPublicOrderTracking } from "../storefront-queries";

export type PublicOrderTrackingData = NonNullable<
    Awaited<ReturnType<typeof getPublicOrderTracking>>
>;

function formatDateTime(date: Date | string) {
    return new Intl.DateTimeFormat("en-NG", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Lagos",
    }).format(new Date(date));
}

function formatCountdown(msRemaining: number): string {
    if (msRemaining <= 0) return "Expired";
    const totalSeconds = Math.floor(msRemaining / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) return `${hours}h ${minutes}m remaining`;
    return `${minutes}m ${String(seconds).padStart(2, "0")}s remaining`;
}

export function PublicOrderTracking({
    data,
}: {
    data: PublicOrderTrackingData;
}) {
    const router = useRouter();
    const { vendor, order, customer, items, checkoutAccount } = data;

    const isCancelled = order.fulfillmentStatus === "CANCELLED";
    const isDelivered = order.fulfillmentStatus === "COMPLETED";
    const isDispatched = order.fulfillmentStatus === "DISPATCHED";
    const isPaid = order.paymentStatus === "PAID";
    const hasBalance = order.balanceDueKobo > 0 && !isCancelled;

    // Hold countdown ticker
    const [msLeft, setMsLeft] = useState<number | null>(() =>
        order.reservationExpiresAt
            ? new Date(order.reservationExpiresAt).getTime() - Date.now()
            : null,
    );

    useEffect(() => {
        if (!order.reservationExpiresAt || isCancelled || isPaid) {
            setMsLeft(null);
            return;
        }
        const target = new Date(order.reservationExpiresAt).getTime();
        const tick = () => setMsLeft(Math.max(0, target - Date.now()));
        tick();
        const timer = setInterval(tick, 1000);
        return () => clearInterval(timer);
    }, [order.reservationExpiresAt, isCancelled, isPaid]);

    // Keep active order saved in localStorage on this device
    useEffect(() => {
        try {
            const key = `vd_active_order_${vendor.slug}`;
            if (isDelivered || isCancelled) {
                localStorage.removeItem(key);
            } else {
                localStorage.setItem(
                    key,
                    JSON.stringify({
                        orderCode: order.orderCode,
                        trackingToken: order.trackingToken,
                        createdAt: new Date(order.orderedAt).getTime(),
                    }),
                );
            }
        } catch {
            // ignore storage errors
        }
    }, [vendor.slug, order.orderCode, order.trackingToken, order.orderedAt, isDelivered, isCancelled]);

    // Copy states
    const [copiedAcct, setCopiedAcct] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);

    // Mandatory proof form state
    const [proofMode, setProofMode] = useState<
        "RECEIPT_IMAGE" | "USSD_OR_THIRD_PARTY"
    >("RECEIPT_IMAGE");
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [senderName, setSenderName] = useState(
        order.paymentClaimedSenderName ?? "",
    );
    const [senderBank, setSenderBank] = useState(order.paymentClaimedBank ?? "");
    const [submittingProof, setSubmittingProof] = useState(false);
    const [showResubmit, setShowResubmit] = useState(false);

    // Confirm delivery button
    const [confirmingDelivery, setConfirmingDelivery] = useState(false);

    useEffect(() => {
        return () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
        };
    }, [previewUrl]);

    function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0] ?? null;
        if (!file) return;
        if (file.size > 4 * 1024 * 1024) {
            toast.error("Receipt screenshot must be 4 MB or smaller.");
            return;
        }
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setSelectedFile(file);
        setPreviewUrl(URL.createObjectURL(file));
    }

    async function handleSubmitProof(e: React.FormEvent) {
        e.preventDefault();
        if (submittingProof) return;

        let uploadedUrl: string | null = null;

        if (proofMode === "RECEIPT_IMAGE") {
            if (!selectedFile) {
                toast.error("Please select your transfer receipt screenshot.");
                return;
            }

            setSubmittingProof(true);
            try {
                const fd = new FormData();
                fd.append("slug", vendor.slug);
                fd.append("trackingToken", order.trackingToken);
                fd.append("file", selectedFile);

                const uploadRes = await fetch("/api/storefront/payment-proof", {
                    method: "POST",
                    body: fd,
                });
                const uploadJson = (await uploadRes.json()) as {
                    ok: boolean;
                    url?: string;
                    error?: string;
                };

                if (!uploadRes.ok || !uploadJson.ok || !uploadJson.url) {
                    toast.error(
                        uploadJson.error || "Could not upload screenshot. Try again.",
                    );
                    setSubmittingProof(false);
                    return;
                }
                uploadedUrl = uploadJson.url;
            } catch {
                toast.error("Network error while uploading screenshot. Try again.");
                setSubmittingProof(false);
                return;
            }
        } else {
            if (!senderName.trim()) {
                toast.error("Enter the name on the bank account you paid from.");
                return;
            }
            if (!senderBank.trim()) {
                toast.error("Enter the bank or app used for the transfer.");
                return;
            }
            setSubmittingProof(true);
        }

        const res = await submitStorefrontPaymentProofAction({
            slug: vendor.slug,
            trackingToken: order.trackingToken,
            proofMode,
            proofUrl: uploadedUrl,
            senderName: senderName.trim() || null,
            senderBank: senderBank.trim() || null,
        });
        setSubmittingProof(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        toast.success("Payment proof sent! The vendor will confirm your alert shortly.");
        setSelectedFile(null);
        setShowResubmit(false);
        router.refresh();
    }

    async function handleConfirmDelivery() {
        if (confirmingDelivery) return;
        setConfirmingDelivery(true);
        const res = await confirmCustomerDeliveryAction(
            vendor.slug,
            order.trackingToken,
        );
        setConfirmingDelivery(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        toast.success("Thanks for confirming! Your order is marked Delivered.");
        router.refresh();
    }

    async function handleCopyTrackingLink() {
        const url = window.location.href;
        await navigator.clipboard.writeText(url);
        setCopiedLink(true);
        toast.success("Tracking link copied");
        setTimeout(() => setCopiedLink(false), 2500);
    }

    const vendorSupportWhatsApp = vendor.whatsappNumber
        ? buildWhatsAppUrl(
            vendor.whatsappNumber,
            `Hi ${vendor.businessName}, I'm checking on my order ${order.orderCode}.`,
        )
        : null;

    // Milestone timeline steps
    const steps = [
        {
            label: "Order placed",
            detail: formatDateTime(order.orderedAt),
            done: true,
            active: false,
        },
        {
            label: isPaid
                ? "Payment confirmed"
                : order.paymentClaimedAt
                    ? "Payment proof received"
                    : "Waiting for payment",
            detail: isPaid
                ? `Paid ${formatNaira(order.amountPaidKobo)}`
                : order.paymentClaimedAt
                    ? `Sent ${formatDateTime(order.paymentClaimedAt)} · awaiting bank alert check`
                    : `Balance due: ${formatNaira(order.balanceDueKobo)}`,
            done: isPaid,
            active: !isCancelled && !isPaid,
        },
        {
            label:
                order.fulfillmentMode === "PICKUP"
                    ? "Ready for pickup"
                    : "Out with rider",
            detail: isDispatched || isDelivered
                ? order.riderName
                    ? `Rider: ${order.riderName}${order.estimatedDeliveryNote ? ` · ${order.estimatedDeliveryNote}` : ""}`
                    : order.estimatedDeliveryNote || "Package has left the shop"
                : "We'll update this once your package is on the way",
            done: isDispatched || isDelivered,
            active: !isCancelled && isPaid && !isDispatched && !isDelivered,
        },
        {
            label: "Delivered",
            detail: isDelivered
                ? order.customerConfirmedDeliveryAt
                    ? `Confirmed received ${formatDateTime(order.customerConfirmedDeliveryAt)}`
                    : "Order completed"
                : "Pending delivery",
            done: isDelivered,
            active: !isCancelled && isDispatched,
        },
    ];
    return (
        <main className="min-h-screen bg-background pb-16">
            {/* Top Bar */}
            <header className="border-b border-border bg-card">
                <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-4">
                    <Link
                        href={`/${vendor.slug}`}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        {vendor.businessName}
                    </Link>

                    <button
                        type="button"
                        onClick={handleCopyTrackingLink}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                    >
                        {copiedLink ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                            <Share2 className="h-3.5 w-3.5" />
                        )}
                        {copiedLink ? "Link copied" : "Save / Copy link"}
                    </button>
                </div>
            </header>

            <div className="mx-auto max-w-2xl space-y-5 px-4 pt-6">
                {/* Order Header Card */}
                <section className="rounded-2xl border border-border bg-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <p className="text-xs font-medium text-muted-foreground">
                                Order reference
                            </p>
                            <h1 className="mt-0.5 font-mono text-2xl font-bold tracking-tight text-foreground">
                                {order.orderCode}
                            </h1>
                            <p className="mt-1 text-xs text-muted-foreground">
                                For {customer.name} · {formatDateTime(order.orderedAt)}
                            </p>
                        </div>

                        <div className="text-right">
                            <p className="text-xs text-muted-foreground">Total</p>
                            <p className="money text-xl font-bold text-foreground">
                                {formatNaira(order.totalKobo)}
                            </p>
                            {isPaid ? (
                                <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Paid
                                </span>
                            ) : isCancelled ? (
                                <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                                    <XCircle className="h-3 w-3" />
                                    Cancelled
                                </span>
                            ) : (
                                <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                                    Owes {formatNaira(order.balanceDueKobo)}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Reservation Countdown Banner */}
                    {!isCancelled && !isPaid && !order.paymentClaimedAt && msLeft !== null && (
                        <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950">
                            <Clock className="h-4 w-4 shrink-0 text-amber-600" />
                            <span>
                                Your items are reserved for{" "}
                                <strong>{formatCountdown(msLeft)}</strong>. Transfer and upload
                                proof below to lock in your order.
                            </span>
                        </div>
                    )}

                    {/* Cancelled Reason */}
                    {isCancelled && (
                        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-900">
                            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                            <div>
                                <p className="font-semibold">This order was cancelled</p>
                                {order.cancelReason && (
                                    <p className="mt-0.5 text-rose-800">{order.cancelReason}</p>
                                )}
                                <Link
                                    href={`/${vendor.slug}`}
                                    className="mt-2 inline-block font-semibold underline"
                                >
                                    Return to {vendor.businessName} to place a new order
                                </Link>
                            </div>
                        </div>
                    )}
                </section>

                {/* Payment & Mandatory Proof Section (shown while unpaid / part-paid) */}
                {hasBalance && (
                    <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <h2 className="text-base font-semibold text-foreground">
                                    Complete your transfer
                                </h2>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    Transfer{" "}
                                    <strong className="money text-foreground">
                                        {formatNaira(order.balanceDueKobo)}
                                    </strong>{" "}
                                    using <strong className="font-mono">{order.orderCode}</strong>{" "}
                                    as narration, then submit your proof below.
                                </p>
                            </div>
                            <Landmark className="h-5 w-5 shrink-0 text-muted-foreground" />
                        </div>

                        {checkoutAccount && checkoutAccount.accountNumber ? (
                            <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <p className="text-xs text-muted-foreground">
                                            {checkoutAccount.bankName || checkoutAccount.name}
                                        </p>
                                        <p className="mt-0.5 font-mono text-lg font-bold tracking-wider text-foreground">
                                            {checkoutAccount.accountNumber}
                                        </p>
                                        <p className="mt-0.5 text-xs font-medium text-foreground">
                                            {vendor.businessName}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            await navigator.clipboard.writeText(
                                                checkoutAccount.accountNumber!,
                                            );
                                            setCopiedAcct(true);
                                            toast.success("Account number copied!");
                                            setTimeout(() => setCopiedAcct(false), 2500);
                                        }}
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-foreground px-3.5 py-2 text-xs font-semibold text-background hover:opacity-90"
                                    >
                                        {copiedAcct ? (
                                            <Check className="h-3.5 w-3.5" />
                                        ) : (
                                            <Copy className="h-3.5 w-3.5" />
                                        )}
                                        {copiedAcct ? "Copied" : "Copy number"}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900">
                                {vendor.businessName} hasn’t added a checkout bank account yet.{" "}
                                {vendorSupportWhatsApp && (
                                    <a
                                        href={vendorSupportWhatsApp}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-semibold underline"
                                    >
                                        Message them on WhatsApp for payment details
                                    </a>
                                )}
                            </div>
                        )}

                        {/* Proof Already Submitted State */}
                        {order.paymentClaimedAt && !showResubmit ? (
                            <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                                <div className="flex items-start gap-2.5">
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-semibold">
                                            Payment proof submitted
                                        </p>
                                        <p className="mt-0.5 text-emerald-900">
                                            Received {formatDateTime(order.paymentClaimedAt)}.{" "}
                                            {vendor.businessName} will verify your bank alert shortly.
                                            Your items stay reserved while they check.
                                        </p>
                                        {(order.paymentClaimedSenderName ||
                                            order.paymentClaimedBank) && (
                                                <p className="mt-1.5 font-medium">
                                                    Sender: {order.paymentClaimedSenderName}
                                                    {order.paymentClaimedBank
                                                        ? ` (${order.paymentClaimedBank})`
                                                        : ""}
                                                </p>
                                            )}
                                    </div>
                                </div>

                                {order.paymentProofUrl && (
                                    <a
                                        href={order.paymentProofUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-block overflow-hidden rounded-lg border border-emerald-200 bg-white"
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={order.paymentProofUrl}
                                            alt="Submitted payment receipt"
                                            className="max-h-40 w-auto object-contain"
                                        />
                                    </a>
                                )}

                                <div>
                                    <button
                                        type="button"
                                        onClick={() => setShowResubmit(true)}
                                        className="text-xs font-medium text-emerald-900 underline"
                                    >
                                        Upload a different receipt or update sender details
                                    </button>
                                </div>
                            </div>
                        ) : (
                            /* Mandatory Proof Submission Form */
                            <form onSubmit={handleSubmitProof} className="space-y-3.5 pt-1">
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setProofMode("RECEIPT_IMAGE")}
                                        className={cn(
                                            "rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                                            proofMode === "RECEIPT_IMAGE"
                                                ? "border-foreground bg-foreground text-background"
                                                : "border-border bg-background text-foreground hover:bg-secondary",
                                        )}
                                    >
                                        Upload receipt screenshot
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setProofMode("USSD_OR_THIRD_PARTY")}
                                        className={cn(
                                            "rounded-xl border px-3 py-2 text-xs font-medium transition-colors",
                                            proofMode === "USSD_OR_THIRD_PARTY"
                                                ? "border-foreground bg-foreground text-background"
                                                : "border-border bg-background text-foreground hover:bg-secondary",
                                        )}
                                    >
                                        USSD / Paid by someone else
                                    </button>
                                </div>

                                {proofMode === "RECEIPT_IMAGE" ? (
                                    <div className="space-y-2.5">
                                        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-center transition-colors hover:bg-muted/50">
                                            <Upload className="h-5 w-5 text-muted-foreground" />
                                            <span className="mt-2 text-xs font-medium text-foreground">
                                                {selectedFile
                                                    ? selectedFile.name
                                                    : "Tap to choose transfer receipt screenshot"}
                                            </span>
                                            <span className="mt-0.5 text-[11px] text-muted-foreground">
                                                JPG, PNG or WebP (max 4 MB)
                                            </span>
                                            <input
                                                type="file"
                                                accept="image/jpeg,image/png,image/webp"
                                                onChange={handleFileChange}
                                                className="hidden"
                                            />
                                        </label>

                                        {previewUrl && (
                                            <div className="overflow-hidden rounded-xl border border-border bg-muted/20 p-2">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={previewUrl}
                                                    alt="Receipt preview"
                                                    className="mx-auto max-h-48 rounded-lg object-contain"
                                                />
                                            </div>
                                        )}

                                        <input
                                            type="text"
                                            value={senderName}
                                            onChange={(e) => setSenderName(e.target.value)}
                                            placeholder="Account name you paid from (optional, if different from your name)"
                                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                                        />
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        <input
                                            type="text"
                                            required
                                            value={senderName}
                                            onChange={(e) => setSenderName(e.target.value)}
                                            placeholder="Full name on the bank account that sent the money *"
                                            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                                        />
                                        <input
                                            type="text"
                                            required
                                            value={senderBank}
                                            onChange={(e) => setSenderBank(e.target.value)}
                                            placeholder="Bank or app used (e.g. OPay, GTBank, Moniepoint POS) *"
                                            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                                        />
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={submittingProof}
                                    className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                                >
                                    {submittingProof
                                        ? "Sending proof..."
                                        : "I Have Paid — Submit Proof"}
                                </button>
                            </form>
                        )}
                    </section>
                )}

                {/* Rider / Out for Delivery Card + Buyer Confirm Delivery */}
                {!isCancelled &&
                    (isDispatched ||
                        order.riderName ||
                        order.riderPhone ||
                        order.estimatedDeliveryNote) && (
                        <section className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-5 text-sky-950">
                            <div className="flex items-center gap-2">
                                <Bike className="h-5 w-5 text-sky-700" />
                                <h2 className="text-sm font-semibold">
                                    {isDelivered ? "Delivery details" : "Your order is on the way"}
                                </h2>
                            </div>

                            <div className="space-y-1 text-xs">
                                {(order.riderName || order.riderPhone) && (
                                    <p>
                                        Rider: <strong>{order.riderName || "Dispatch Rider"}</strong>
                                        {order.riderPhone ? ` · ${order.riderPhone}` : ""}
                                    </p>
                                )}
                                {order.estimatedDeliveryNote && (
                                    <p>
                                        Estimated arrival:{" "}
                                        <strong>{order.estimatedDeliveryNote}</strong>
                                    </p>
                                )}
                                {order.riderFeeKobo != null && order.riderFeeKobo > 0 && (
                                    <p>
                                        Delivery fee to pay rider on arrival:{" "}
                                        <strong className="money">
                                            {formatNaira(order.riderFeeKobo)}
                                        </strong>
                                    </p>
                                )}
                            </div>

                            <div className="flex flex-wrap gap-2 pt-1">
                                {order.riderPhone && (
                                    <a
                                        href={`tel:${order.riderPhone}`}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                                    >
                                        <Phone className="h-3.5 w-3.5" />
                                        Call Rider
                                    </a>
                                )}

                                {isDispatched && (
                                    <button
                                        type="button"
                                        disabled={confirmingDelivery}
                                        onClick={handleConfirmDelivery}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                                    >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        {confirmingDelivery
                                            ? "Confirming..."
                                            : "I've Received My Order"}
                                    </button>
                                )}
                            </div>
                        </section>
                    )}

                {/* Live Status Timeline */}
                {!isCancelled && (
                    <section className="rounded-2xl border border-border bg-card p-5">
                        <h2 className="mb-4 text-sm font-semibold text-foreground">
                            Order progress
                        </h2>
                        <ol className="space-y-4">
                            {steps.map((step, idx) => (
                                <li key={step.label} className="flex items-start gap-3">
                                    <div className="flex flex-col items-center">
                                        <span
                                            className={cn(
                                                "flex h-6 w-6 items-center justify-center rounded-full border text-xs",
                                                step.done
                                                    ? "border-emerald-600 bg-emerald-600 text-white"
                                                    : step.active
                                                        ? "border-foreground bg-foreground text-background"
                                                        : "border-border bg-muted text-muted-foreground",
                                            )}
                                        >
                                            {step.done ? (
                                                <Check className="h-3.5 w-3.5" />
                                            ) : (
                                                idx + 1
                                            )}
                                        </span>
                                        {idx < steps.length - 1 && (
                                            <span
                                                className={cn(
                                                    "mt-1 h-6 w-px",
                                                    step.done ? "bg-emerald-300" : "bg-border",
                                                )}
                                            />
                                        )}
                                    </div>
                                    <div className="min-w-0 pt-0.5">
                                        <p
                                            className={cn(
                                                "text-sm font-medium",
                                                step.done || step.active
                                                    ? "text-foreground"
                                                    : "text-muted-foreground",
                                            )}
                                        >
                                            {step.label}
                                        </p>
                                        <p className="text-xs text-muted-foreground">{step.detail}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                    </section>
                )}

                {/* Items & Delivery Summary */}
                <section className="rounded-2xl border border-border bg-card">
                    <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
                        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                            <Package className="h-4 w-4 text-muted-foreground" />
                            Order summary
                        </h2>
                        <span className="text-xs text-muted-foreground">
                            {FULFILLMENT_MODE_LABELS[order.fulfillmentMode]}
                        </span>
                    </div>

                    <div className="divide-y divide-border px-5">
                        {items.map((item) => (
                            <div
                                key={item.id}
                                className="flex items-center justify-between gap-3 py-3 text-xs"
                            >
                                <div className="min-w-0">
                                    <p className="font-medium text-foreground">
                                        {item.quantity}× {item.itemNameSnapshot}
                                        {item.variantLabelSnapshot &&
                                            item.variantLabelSnapshot !== "Default" && (
                                                <span className="text-muted-foreground">
                                                    {" "}
                                                    · {item.variantLabelSnapshot}
                                                </span>
                                            )}
                                    </p>
                                </div>
                                <span className="money font-semibold text-foreground">
                                    {formatNaira(item.lineTotalKobo)}
                                </span>
                            </div>
                        ))}
                    </div>

                    <div className="space-y-1.5 border-t border-border bg-muted/25 px-5 py-3.5 text-xs">
                        <div className="flex justify-between text-muted-foreground">
                            <span>Items subtotal</span>
                            <span className="money">{formatNaira(order.subtotalKobo)}</span>
                        </div>
                        {order.discountKobo > 0 && (
                            <div className="flex justify-between text-emerald-700">
                                <span>Discount</span>
                                <span className="money">−{formatNaira(order.discountKobo)}</span>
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
                        <div className="flex justify-between border-t border-border pt-2 text-sm font-bold text-foreground">
                            <span>Total</span>
                            <span className="money">{formatNaira(order.totalKobo)}</span>
                        </div>
                    </div>

                    {(order.deliveryAddress ||
                        (order.fulfillmentMode === "PICKUP" && vendor.businessAddress)) && (
                            <div className="border-t border-border px-5 py-3.5 text-xs text-muted-foreground">
                                <p className="font-medium text-foreground">
                                    {order.fulfillmentMode === "PICKUP"
                                        ? "Pickup address"
                                        : "Delivery address"}
                                </p>
                                <p className="mt-0.5">
                                    {order.fulfillmentMode === "PICKUP"
                                        ? vendor.businessAddress
                                        : order.deliveryAddress}
                                </p>
                            </div>
                        )}
                </section>

                {/* Quiet Help Footer */}
                {vendorSupportWhatsApp && (
                    <div className="flex items-center justify-between rounded-2xl border border-border bg-card px-4 py-3.5 text-xs">
                        <span className="flex items-center gap-2 text-muted-foreground">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            Need help with this order?
                        </span>
                        <a
                            href={vendorSupportWhatsApp}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:underline"
                        >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Message {vendor.businessName}
                        </a>
                    </div>
                )}
            </div>
        </main>
    );
}