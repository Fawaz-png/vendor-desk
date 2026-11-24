"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { NairaInput } from "@/shared/components/naira-input";
import { formatNaira } from "@/shared/lib/money";
import { recordOrderPaymentAction } from "../actions";
import {
    PAYMENT_METHOD_LABELS,
    PAYMENT_METHODS,
    type PaymentMethod,
} from "../constants";
import type { DispatchAccountOption } from "./assign-dispatch-sheet";

export type PaymentOrderTarget = {
    id: string;
    orderCode: string;
    customerName: string;
    totalKobo: number;
    amountPaidKobo: number;
    balanceDueKobo: number;
};

type RecordPaymentSheetProps = {
    open: boolean;
    onClose: () => void;
    order: PaymentOrderTarget | null;
    accounts: DispatchAccountOption[];
    onSuccess?: () => void;
};

export function RecordPaymentSheet({
    open,
    onClose,
    order,
    accounts,
    onSuccess,
}: RecordPaymentSheetProps) {
    const [amountKobo, setAmountKobo] = useState<number | null>(null);
    const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
    const [paymentMethod, setPaymentMethod] =
        useState<PaymentMethod>("BANK_TRANSFER");
    const [reference, setReference] = useState("");
    const [note, setNote] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!open || !order) return;
        setAmountKobo(order.balanceDueKobo > 0 ? order.balanceDueKobo : null);
        setAccountId(accounts[0]?.id ?? "");
        setPaymentMethod("BANK_TRANSFER");
        setReference("");
        setNote("");
    }, [open, order, accounts]);

    if (!order) return null;

    async function handleSubmit() {
        if (!order || isSubmitting) return;
        if (!amountKobo || amountKobo <= 0) {
            toast.error("Enter the payment amount.");
            return;
        }
        if (amountKobo > order.balanceDueKobo) {
            toast.error("Payment cannot exceed the remaining balance.");
            return;
        }
        if (!accountId) {
            toast.error("Select the account that received this payment.");
            return;
        }

        setIsSubmitting(true);
        const result = await recordOrderPaymentAction({
            orderId: order.id,
            accountId,
            amountKobo,
            paymentMethod,
            reference: reference.trim() || null,
            note: note.trim() || null,
        });
        setIsSubmitting(false);

        if (!result.ok) {
            toast.error(result.error);
            return;
        }

        toast.success(`Recorded ${formatNaira(amountKobo)} for ${order.orderCode}`);
        onSuccess?.();
        onClose();
    }

    return (
        <SlideOverSheet
            open={open}
            onClose={onClose}
            title={`Record Payment · ${order.orderCode}`}
            subtitle={`${order.customerName} · Balance owed: ${formatNaira(order.balanceDueKobo)}`}
            width="md"
            footer={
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
                        disabled={isSubmitting || !amountKobo || amountKobo <= 0}
                        className="rounded-lg bg-foreground px-5 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-50"
                    >
                        {isSubmitting ? "Saving..." : "Save Payment"}
                    </button>
                </div>
            }
        >
            <div className="space-y-4">
                <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                    <div className="flex justify-between text-muted-foreground">
                        <span>Order total</span>
                        <span className="money">{formatNaira(order.totalKobo)}</span>
                    </div>
                    <div className="mt-1 flex justify-between text-muted-foreground">
                        <span>Already paid</span>
                        <span className="money">{formatNaira(order.amountPaidKobo)}</span>
                    </div>
                    <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                        <span>Balance due</span>
                        <span className="money">{formatNaira(order.balanceDueKobo)}</span>
                    </div>
                </div>

                <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-foreground">
                            Amount received
                        </label>
                        {amountKobo !== order.balanceDueKobo && (
                            <button
                                type="button"
                                onClick={() => setAmountKobo(order.balanceDueKobo)}
                                className="text-xs font-medium text-foreground hover:underline"
                            >
                                Fill full balance ({formatNaira(order.balanceDueKobo)})
                            </button>
                        )}
                    </div>
                    <NairaInput
                        valueKobo={amountKobo}
                        onChangeKobo={setAmountKobo}
                        autoFocus
                    />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                        <label className="text-xs font-medium text-foreground">
                            Paid into account
                        </label>
                        <select
                            value={accountId}
                            onChange={(e) => setAccountId(e.target.value)}
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        >
                            {accounts.map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                    {acc.name}
                                    {acc.isDefaultCheckout ? " (Default)" : ""}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-medium text-foreground">
                            Payment method
                        </label>
                        <select
                            value={paymentMethod}
                            onChange={(e) =>
                                setPaymentMethod(e.target.value as PaymentMethod)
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

                <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">
                        Sender name / reference (optional)
                    </label>
                    <input
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="e.g. Chinedu Okafor transfer"
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                    />
                </div>

                <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">
                        Note (optional)
                    </label>
                    <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g. Final balance settled"
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                    />
                </div>
            </div>
        </SlideOverSheet>
    );
}