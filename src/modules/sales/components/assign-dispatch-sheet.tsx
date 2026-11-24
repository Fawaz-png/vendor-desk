"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
    Bike,
    Check,
    CheckCircle2,
    Copy,
    MessageCircle,
    Wallet,
} from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { NairaInput } from "@/shared/components/naira-input";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import { assignDispatchAndQuoteAction } from "../actions";
import {
    PAYMENT_METHOD_LABELS,
    PAYMENT_METHODS,
    type FulfillmentMode,
    type PaymentMethod,
} from "../constants";
import {
    buildBuyerRiderDetailsMessage,
    buildWhatsAppUrl,
} from "../lib/whatsapp-messages";

export type SavedRiderOption = {
    riderName: string | null;
    riderPhone: string | null;
};

export type DispatchAccountOption = {
    id: string;
    name: string;
    isDefaultCheckout: boolean;
};

export type DispatchOrderTarget = {
    id: string;
    orderCode: string;
    customerName: string;
    customerPhone: string | null;
    fulfillmentMode: FulfillmentMode;
    deliveryFeeKobo: number;
    riderFeeKobo: number | null;
    riderName: string | null;
    riderPhone: string | null;
    estimatedDeliveryNote: string | null;
    totalKobo: number;
    amountPaidKobo: number;
    isUnfulfilled: boolean;
};

type AssignDispatchSheetProps = {
    open: boolean;
    onClose: () => void;
    order: DispatchOrderTarget | null;
    businessName: string;
    recentRiders: SavedRiderOption[];
    accounts: DispatchAccountOption[];
    onSuccess?: () => void;
};

type FeeCollectionChoice = "BUYER_PAYS_RIDER" | "BUYER_PAYS_VENDOR" | "UNCHANGED";

export function AssignDispatchSheet({
    open,
    onClose,
    order,
    businessName,
    recentRiders,
    accounts,
    onSuccess,
}: AssignDispatchSheetProps) {
    const [riderName, setRiderName] = useState("");
    const [riderPhone, setRiderPhone] = useState("");
    const [etaNote, setEtaNote] = useState("");
    const [feeCollection, setFeeCollection] =
        useState<FeeCollectionChoice>("UNCHANGED");
    const [feeKobo, setFeeKobo] = useState<number | null>(null);
    const [markDispatched, setMarkDispatched] = useState(true);

    // Optional out-of-pocket rider expense
    const [logRiderExpense, setLogRiderExpense] = useState(false);
    const [expenseKobo, setExpenseKobo] = useState<number | null>(null);
    const [expenseAccountId, setExpenseAccountId] = useState(
        accounts[0]?.id ?? "",
    );
    const [expenseMethod, setExpenseMethod] =
        useState<PaymentMethod>("BANK_TRANSFER");

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [savedMessage, setSavedMessage] = useState<string | null>(null);
    const [copiedMsg, setCopiedMsg] = useState(false);

    useEffect(() => {
        if (!open || !order) return;
        setRiderName(order.riderName ?? "");
        setRiderPhone(order.riderPhone ?? "");
        setEtaNote(order.estimatedDeliveryNote ?? "");
        setMarkDispatched(order.isUnfulfilled);
        setLogRiderExpense(false);
        setExpenseKobo(null);
        setExpenseAccountId(accounts[0]?.id ?? "");
        setExpenseMethod("BANK_TRANSFER");
        setSavedMessage(null);
        setCopiedMsg(false);

        if (order.fulfillmentMode === "PAY_RIDER_DIRECTLY") {
            setFeeCollection("BUYER_PAYS_RIDER");
            setFeeKobo(order.riderFeeKobo);
        } else if (order.fulfillmentMode === "DYNAMIC_QUOTE") {
            setFeeCollection(
                order.deliveryFeeKobo > 0 ? "BUYER_PAYS_VENDOR" : "BUYER_PAYS_RIDER",
            );
            setFeeKobo(
                order.deliveryFeeKobo > 0 ? order.deliveryFeeKobo : order.riderFeeKobo,
            );
        } else {
            setFeeCollection("UNCHANGED");
            setFeeKobo(null);
        }
    }, [open, order, accounts]);

    if (!order) return null;

    async function handleSubmit() {
        if (!order || isSubmitting) return;

        if (feeCollection === "BUYER_PAYS_VENDOR" && (feeKobo === null || feeKobo < 0)) {
            toast.error("Enter the delivery fee to add to the order total.");
            return;
        }

        if (logRiderExpense) {
            if (!expenseKobo || expenseKobo <= 0) {
                toast.error("Enter how much you paid the rider.");
                return;
            }
            if (!expenseAccountId) {
                toast.error("Select the account you paid the rider from.");
                return;
            }
        }

        setIsSubmitting(true);
        const result = await assignDispatchAndQuoteAction({
            orderId: order.id,
            riderName: riderName.trim() || null,
            riderPhone: riderPhone.trim() || null,
            estimatedDeliveryNote: etaNote.trim() || null,
            feeCollection,
            deliveryFeeKobo: feeCollection === "UNCHANGED" ? null : (feeKobo ?? 0),
            markDispatched,
            vendorPaidRider: logRiderExpense
                ? {
                    accountId: expenseAccountId,
                    amountKobo: expenseKobo!,
                    paymentMethod: expenseMethod,
                }
                : null,
        });
        setIsSubmitting(false);

        if (!result.ok) {
            toast.error(result.error);
            return;
        }

        const updatedTotal = result.data.totalKobo;
        const balanceDueKobo = Math.max(0, updatedTotal - order.amountPaidKobo);
        const msg = buildBuyerRiderDetailsMessage({
            businessName,
            orderCode: order.orderCode,
            customerName: order.customerName,
            riderName: riderName.trim() || null,
            riderPhone: riderPhone.trim() || null,
            riderFeeKobo:
                feeCollection === "BUYER_PAYS_RIDER" ? (feeKobo ?? null) : null,
            deliveryFeeKobo:
                feeCollection === "BUYER_PAYS_VENDOR"
                    ? (feeKobo ?? 0)
                    : order.deliveryFeeKobo,
            balanceDueKobo,
            estimatedDeliveryNote: etaNote.trim() || null,
        });

        setSavedMessage(msg);
        toast.success(
            markDispatched
                ? `${order.orderCode} marked With Rider`
                : `Dispatch details updated for ${order.orderCode}`,
        );
        onSuccess?.();
    }

    return (
        <SlideOverSheet
            open={open}
            onClose={onClose}
            title={
                savedMessage
                    ? `${order.orderCode} Dispatch Ready`
                    : `Dispatch · ${order.orderCode}`
            }
            subtitle={`Customer: ${order.customerName}`}
            width="md"
            footer={
                savedMessage ? (
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg bg-foreground px-5 py-2 text-sm font-medium text-background"
                        >
                            Done
                        </button>
                    </div>
                ) : (
                    <div className="flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={isSubmitting}
                            className="rounded-lg bg-foreground px-5 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-50"
                        >
                            {isSubmitting
                                ? "Saving..."
                                : markDispatched
                                    ? "Save & Send with Rider"
                                    : "Save Dispatch Details"}
                        </button>
                    </div>
                )
            }
        >
            {savedMessage ? (
                <div className="space-y-4 py-2">
                    <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-950">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                        <div>
                            <p className="text-sm font-semibold">
                                Rider details saved for {order.orderCode}
                            </p>
                            <p className="mt-0.5 text-xs text-emerald-800">
                                Send the rider’s name, phone, and fee straight to{" "}
                                {order.customerName} in one tap.
                            </p>
                        </div>
                    </div>

                    <a
                        href={buildWhatsAppUrl(order.customerPhone, savedMessage)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                    >
                        <MessageCircle className="h-4 w-4" />
                        Send Rider Details on WhatsApp
                    </a>

                    <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Message preview
                            </span>
                            <button
                                type="button"
                                onClick={async () => {
                                    await navigator.clipboard.writeText(savedMessage);
                                    setCopiedMsg(true);
                                    toast.success("Copied message");
                                    setTimeout(() => setCopiedMsg(false), 2000);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                            >
                                {copiedMsg ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                )}
                                {copiedMsg ? "Copied" : "Copy"}
                            </button>
                        </div>
                        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                            {savedMessage}
                        </pre>
                    </div>
                </div>
            ) : (
                <div className="space-y-5">
                    {/* Recent Riders 1-tap pills */}
                    {recentRiders.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="text-xs font-medium text-muted-foreground">
                                Recent riders (tap to fill)
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {recentRiders.map((r, idx) => (
                                    <button
                                        key={`${r.riderName}-${r.riderPhone}-${idx}`}
                                        type="button"
                                        onClick={() => {
                                            setRiderName(r.riderName ?? "");
                                            setRiderPhone(r.riderPhone ?? "");
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                                    >
                                        <Bike className="h-3.5 w-3.5 text-muted-foreground" />
                                        <span>{r.riderName || r.riderPhone}</span>
                                        {r.riderName && r.riderPhone && (
                                            <span className="text-muted-foreground">
                                                · {r.riderPhone}
                                            </span>
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Rider Details */}
                    <div className="space-y-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Rider / Waybill Info
                        </h3>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <input
                                type="text"
                                value={riderName}
                                onChange={(e) => setRiderName(e.target.value)}
                                placeholder="Rider name (e.g. Musa)"
                                className="rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                            <input
                                type="tel"
                                value={riderPhone}
                                onChange={(e) => setRiderPhone(e.target.value)}
                                placeholder="Rider phone (e.g. 0803...)"
                                className="rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        </div>
                        <input
                            type="text"
                            value={etaNote}
                            onChange={(e) => setEtaNote(e.target.value)}
                            placeholder="ETA / note (e.g. Today 2 PM – 5 PM)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                    </div>

                    {/* Delivery Fee Handling */}
                    <div className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Delivery Fee
                        </h3>

                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                            {(
                                [
                                    {
                                        value: "BUYER_PAYS_RIDER",
                                        label: "Buyer pays rider",
                                    },
                                    {
                                        value: "BUYER_PAYS_VENDOR",
                                        label: "Add to order total",
                                    },
                                    {
                                        value: "UNCHANGED",
                                        label: "No change / Pickup",
                                    },
                                ] as const
                            ).map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => setFeeCollection(opt.value)}
                                    className={cn(
                                        "rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                                        feeCollection === opt.value
                                            ? "border-foreground bg-foreground text-background"
                                            : "border-border bg-card text-foreground hover:bg-secondary",
                                    )}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>

                        {feeCollection !== "UNCHANGED" && (
                            <div className="space-y-1">
                                <label className="text-xs text-muted-foreground">
                                    {feeCollection === "BUYER_PAYS_RIDER"
                                        ? "Amount buyer will pay the rider on arrival (shown to buyer, not added to your revenue)"
                                        : `Delivery fee to add to order total (current total: ${formatNaira(order.totalKobo)})`}
                                </label>
                                <NairaInput
                                    valueKobo={feeKobo}
                                    onChangeKobo={setFeeKobo}
                                    placeholder="0"
                                />
                            </div>
                        )}
                    </div>

                    {/* Optional Vendor Out-of-Pocket Rider Expense */}
                    {accounts.length > 0 && (
                        <div className="rounded-xl border border-border bg-muted/30 p-3.5">
                            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                                <input
                                    type="checkbox"
                                    checked={logRiderExpense}
                                    onChange={(e) => {
                                        setLogRiderExpense(e.target.checked);
                                        if (e.target.checked && !expenseKobo && feeKobo) {
                                            setExpenseKobo(feeKobo);
                                        }
                                    }}
                                    className="h-4 w-4 rounded border-input"
                                />
                                <Wallet className="h-3.5 w-3.5 text-muted-foreground" />
                                I paid the rider out of my account (log expense)
                            </label>

                            {logRiderExpense && (
                                <div className="mt-3 space-y-2.5">
                                    <NairaInput
                                        valueKobo={expenseKobo}
                                        onChangeKobo={setExpenseKobo}
                                        placeholder="Amount paid to rider"
                                    />
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        <select
                                            value={expenseAccountId}
                                            onChange={(e) => setExpenseAccountId(e.target.value)}
                                            className="rounded-lg border border-input bg-card px-3 py-2 text-xs"
                                        >
                                            {accounts.map((acc) => (
                                                <option key={acc.id} value={acc.id}>
                                                    {acc.name}
                                                </option>
                                            ))}
                                        </select>
                                        <select
                                            value={expenseMethod}
                                            onChange={(e) =>
                                                setExpenseMethod(e.target.value as PaymentMethod)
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

                    {order.isUnfulfilled && (
                        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card p-3 text-xs font-medium text-foreground">
                            <input
                                type="checkbox"
                                checked={markDispatched}
                                onChange={(e) => setMarkDispatched(e.target.checked)}
                                className="h-4 w-4 rounded border-input"
                            />
                            Mark order as With Rider now (deducts reserved stock)
                        </label>
                    )}
                </div>
            )}
        </SlideOverSheet>
    );
}