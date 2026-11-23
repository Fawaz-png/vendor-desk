"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import { restockBatchAction } from "../actions";
import {
    formatNairaCompact,
    getActionErrorMessage,
} from "@/shared/lib/formatters";
import {
    allocateWaybillFee,
    calculateBatchRestockCost,
    calculateWeightedAverageCost,
} from "../wac";
import { NairaInput } from "@/shared/components/naira-input";
import { QuantityInput } from "@/shared/components/quantity-input";
import { QuickTip } from "@/shared/components/quick-tip";
import { SlideOverSheet } from "./slide-over-sheet";

export type RestockableVariantOption = {
    variantId: string;
    productId: string;
    productName: string;
    variantLabel: string;
    isDefault: boolean;
    unit: string | null;
    stockQuantity: number;
    costPriceKobo: number | null;
};

export type RestockSupplierOption = {
    id: string;
    name: string;
    phone: string | null;
};

export type RestockAccountOption = {
    id: string;
    name: string;
    type: string;
    bankName: string | null;
};

type RestockSheetProps = {
    open: boolean;
    onClose: () => void;
    initialVariant?: RestockableVariantOption | null;
    availableVariants: RestockableVariantOption[];
    suppliers: RestockSupplierOption[];
    accounts: RestockAccountOption[];
    onSuccess?: () => void;
};

type DraftLine = {
    key: string;
    variantId: string;
    quantity: string;
    costInputMode: "UNIT_COST" | "BATCH_TOTAL";
    amountKobo: number | null;
};

type DraftPayment = {
    key: string;
    accountId: string;
    amountKobo: number | null;
};

type PaymentPreset = "FULL" | "PART" | "CREDIT";

type DraftStop = {
    key: string;
    fundingMode: "RECORD_PAYMENT" | "ALREADY_OWNED";
    paymentPreset: PaymentPreset;
    supplierMode: "EXISTING" | "NEW";
    supplierId: string;
    newSupplierName: string;
    dueDate: string;
    note: string;
    items: DraftLine[];
    payments: DraftPayment[];
};

function uid(): string {
    return Math.random().toString(36).slice(2, 9);
}

function todayDateInput(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function RestockSheet({
    open,
    onClose,
    initialVariant = null,
    availableVariants,
    suppliers,
    accounts,
    onSuccess,
}: RestockSheetProps) {
    const title = initialVariant
        ? initialVariant.isDefault
            ? `Add stock · ${initialVariant.productName}`
            : `Add stock · ${initialVariant.productName} (${initialVariant.variantLabel})`
        : "Add stock from a purchase";

    return (
        <SlideOverSheet
            open={open}
            onClose={onClose}
            title={title}
            subtitle="Add the items you bought. We’ll update your stock and item cost, and record any payment you made."
            width="xl"
        >
            {open ? (
                <RestockForm
                    key={initialVariant?.variantId ?? "market-run"}
                    initialVariant={initialVariant}
                    availableVariants={availableVariants}
                    suppliers={suppliers}
                    accounts={accounts}
                    onClose={onClose}
                    onSuccess={onSuccess}
                />
            ) : null}
        </SlideOverSheet>
    );
}

function RestockForm({
    initialVariant,
    availableVariants,
    suppliers,
    accounts,
    onClose,
    onSuccess,
}: {
    initialVariant: RestockableVariantOption | null;
    availableVariants: RestockableVariantOption[];
    suppliers: RestockSupplierOption[];
    accounts: RestockAccountOption[];
    onClose: () => void;
    onSuccess?: () => void;
}) {
    const defaultAccountId = accounts[0]?.id ?? "";
    const today = todayDateInput();

    const makeEmptyLine = (variant?: RestockableVariantOption | null): DraftLine => ({
        key: uid(),
        variantId: variant?.variantId ?? availableVariants[0]?.variantId ?? "",
        quantity: "1",
        costInputMode: "UNIT_COST",
        amountKobo: variant?.costPriceKobo ?? null,
    });

    const makeStop = (variant?: RestockableVariantOption | null): DraftStop => ({
        key: uid(),
        fundingMode: "RECORD_PAYMENT",
        paymentPreset: "FULL",
        supplierMode: "EXISTING",
        supplierId: "",
        newSupplierName: "",
        dueDate: "",
        note: "",
        items: [makeEmptyLine(variant)],
        payments: defaultAccountId
            ? [{ key: uid(), accountId: defaultAccountId, amountKobo: null }]
            : [],
    });

    const [stops, setStops] = useState<DraftStop[]>(() => [
        makeStop(initialVariant),
    ]);
    const [waybillAmountKobo, setWaybillAmountKobo] = useState<number | null>(
        null,
    );
    const [waybillPaymentMode, setWaybillPaymentMode] = useState<
        "PAID_SEPARATELY" | "INCLUDED_WITH_SUPPLIER" | "ALREADY_OWNED"
    >("PAID_SEPARATELY");
    const [waybillAccountId, setWaybillAccountId] =
        useState<string>(defaultAccountId);
    const [occurredDate, setOccurredDate] = useState<string>(today);
    const [error, setError] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();

    const variantMap = useMemo(
        () => new Map(availableVariants.map((v) => [v.variantId, v])),
        [availableVariants],
    );

    const effectiveWaybillMode =
        stops.length > 1 && waybillPaymentMode === "INCLUDED_WITH_SUPPLIER"
            ? "PAID_SEPARATELY"
            : waybillPaymentMode;

    // Live landed-cost & WAC preview across all stops
    const preview = useMemo(() => {
        const flatLines: Array<{
            stopIndex: number;
            lineKey: string;
            variantId: string;
            quantity: number;
            costInputMode: "UNIT_COST" | "BATCH_TOTAL";
            amountKobo: number;
            goodsCostKobo: number;
        }> = [];

        stops.forEach((stop, stopIndex) => {
            for (const item of stop.items) {
                const qty = Number.parseInt(item.quantity, 10);
                const amt = item.amountKobo ?? 0;
                if (!item.variantId || !Number.isInteger(qty) || qty <= 0) {
                    continue;
                }
                const goodsCostKobo =
                    item.costInputMode === "UNIT_COST" ? qty * amt : amt;
                flatLines.push({
                    stopIndex,
                    lineKey: item.key,
                    variantId: item.variantId,
                    quantity: qty,
                    costInputMode: item.costInputMode,
                    amountKobo: amt,
                    goodsCostKobo,
                });
            }
        });

        const totalWaybill = waybillAmountKobo ?? 0;
        const allocatedWaybills =
            flatLines.length > 0
                ? allocateWaybillFee(
                    flatLines.map((l) => ({
                        goodsCostKobo: l.goodsCostKobo,
                        quantity: l.quantity,
                    })),
                    totalWaybill,
                )
                : [];

        // Simulate sequential WAC so same variant across two stops blends accurately
        const runningState = new Map<
            string,
            { qty: number; costKobo: number | null }
        >();

        const linePreviews = flatLines.map((line, idx) => {
            const v = variantMap.get(line.variantId);
            const current = runningState.get(line.variantId) ?? {
                qty: v?.stockQuantity ?? 0,
                costKobo: v?.costPriceKobo ?? null,
            };

            const lineWaybill = allocatedWaybills[idx] ?? 0;
            const batchCost = calculateBatchRestockCost({
                quantity: line.quantity,
                costInputMode: line.costInputMode,
                amountKobo: line.amountKobo,
                waybillFeeKobo: lineWaybill,
            });
            const wac = calculateWeightedAverageCost({
                currentQty: current.qty,
                currentUnitCostKobo: current.costKobo,
                addedQty: line.quantity,
                incomingUnitCostKobo: batchCost.incomingUnitCostKobo,
            });

            runningState.set(line.variantId, {
                qty: wac.newQty,
                costKobo: wac.newUnitCostKobo,
            });

            return {
                ...line,
                variant: v,
                prevQty: current.qty,
                prevCostKobo: current.costKobo,
                allocatedWaybillKobo: lineWaybill,
                incomingUnitCostKobo: batchCost.incomingUnitCostKobo,
                totalLandedCostKobo: batchCost.totalLandedCostKobo,
                newQty: wac.newQty,
                newCostKobo: wac.newUnitCostKobo,
            };
        });

        const stopPayables = stops.map((_, stopIndex) => {
            const stopLines = linePreviews.filter(
                (l) => l.stopIndex === stopIndex,
            );
            const goods = stopLines.reduce((s, l) => s + l.goodsCostKobo, 0);
            const wb = stopLines.reduce((s, l) => s + l.allocatedWaybillKobo, 0);
            return (
                goods +
                (effectiveWaybillMode === "INCLUDED_WITH_SUPPLIER" ? wb : 0)
            );
        });

        const grandTotalUnits = linePreviews.reduce((s, l) => s + l.quantity, 0);
        const grandTotalLandedKobo = linePreviews.reduce(
            (s, l) => s + l.totalLandedCostKobo,
            0,
        );

        return {
            linePreviews,
            stopPayables,
            grandTotalUnits,
            grandTotalLandedKobo,
        };
    }, [stops, waybillAmountKobo, effectiveWaybillMode, variantMap]);

    const accountMap = useMemo(
        () => new Map(accounts.map((account) => [account.id, account.name])),
        [accounts],
    );

    const supplierMap = useMemo(
        () => new Map(suppliers.map((supplier) => [supplier.id, supplier.name])),
        [suppliers],
    );

    const moneySummary = useMemo(() => {
        const debits: Array<{ label: string; amountKobo: number }> = [];
        const credits: Array<{ supplierName: string; amountKobo: number }> = [];

        stops.forEach((stop, index) => {
            if (stop.fundingMode !== "RECORD_PAYMENT") return;

            const payable = preview.stopPayables[index] ?? 0;
            if (payable <= 0) return;

            let paid = 0;
            if (stop.paymentPreset === "FULL") {
                const accountId =
                    stop.payments[0]?.accountId || defaultAccountId;
                debits.push({
                    label: accountMap.get(accountId) ?? "Selected account",
                    amountKobo: payable,
                });
                paid = payable;
            } else if (stop.paymentPreset === "PART") {
                for (const payment of stop.payments) {
                    if (payment.amountKobo && payment.amountKobo > 0) {
                        debits.push({
                            label:
                                accountMap.get(payment.accountId) ??
                                "Selected account",
                            amountKobo: payment.amountKobo,
                        });
                        paid += payment.amountKobo;
                    }
                }
            }

            const unpaid = Math.max(0, payable - paid);
            if (unpaid > 0) {
                const supplierName =
                    stop.supplierMode === "NEW"
                        ? stop.newSupplierName.trim() || "New seller"
                        : supplierMap.get(stop.supplierId) ??
                          "No seller selected";
                credits.push({ supplierName, amountKobo: unpaid });
            }
        });

        const waybillKobo = waybillAmountKobo ?? 0;
        if (
            effectiveWaybillMode === "PAID_SEPARATELY" &&
            waybillKobo > 0
        ) {
            debits.push({
                label: `${accountMap.get(waybillAccountId) ?? "Selected account"} (delivery fee)`,
                amountKobo: waybillKobo,
            });
        }

        return { debits, credits };
    }, [
        stops,
        preview.stopPayables,
        defaultAccountId,
        accountMap,
        supplierMap,
        waybillAmountKobo,
        effectiveWaybillMode,
        waybillAccountId,
    ]);

    function updateStop(stopKey: string, updater: (s: DraftStop) => DraftStop) {
        setStops((prev) =>
            prev.map((s) => (s.key === stopKey ? updater(s) : s)),
        );
    }

    function addSupplierStop() {
        setStops((prev) => [...prev, makeStop(null)]);
    }

    function removeStop(stopKey: string) {
        setStops((prev) => prev.filter((s) => s.key !== stopKey));
    }

    function formatVariantOptionLabel(v: RestockableVariantOption): string {
        return v.isDefault
            ? v.productName
            : `${v.productName} — ${v.variantLabel}`;
    }

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);

        const payloadStops: Array<{
            items: Array<{
                variantId: string;
                quantity: number;
                costInputMode: DraftLine["costInputMode"];
                amountKobo: number;
            }>;
            fundingMode: DraftStop["fundingMode"];
            payments: Array<{ accountId: string; amountKobo: number }>;
            supplierId: string | null;
            newSupplierName: string | null;
            dueDate: Date | null;
            note: string | null;
        }> = [];

        for (let sIdx = 0; sIdx < stops.length; sIdx++) {
            const stop = stops[sIdx]!;
            const stopPayable = preview.stopPayables[sIdx] ?? 0;

            const items = [];
            for (const item of stop.items) {
                const qty = Number.parseInt(item.quantity, 10);
                if (!item.variantId) {
                    setError("Choose an item option for every row.");
                    return;
                }
                if (!Number.isInteger(qty) || qty <= 0) {
                    setError("Quantity must be at least 1 for every row.");
                    return;
                }
                if (item.amountKobo === null || item.amountKobo < 0) {
                    setError("Enter a valid cost (₦0 or more) for every row.");
                    return;
                }
                items.push({
                    variantId: item.variantId,
                    quantity: qty,
                    costInputMode: item.costInputMode,
                    amountKobo: item.amountKobo,
                });
            }

            let payments: Array<{ accountId: string; amountKobo: number }> = [];
            if (stop.fundingMode === "RECORD_PAYMENT" && stopPayable > 0) {
                if (stop.paymentPreset === "FULL") {
                    const accountId =
                        stop.payments[0]?.accountId || defaultAccountId;
                    if (!accountId) {
                        setError("Select the account used to pay.");
                        return;
                    }
                    payments = [{ accountId, amountKobo: stopPayable }];
                } else if (stop.paymentPreset === "PART") {
                    for (const p of stop.payments) {
                        if (!p.accountId) {
                            setError("Select an account for each payment row.");
                            return;
                        }
                        if (!p.amountKobo || p.amountKobo <= 0) {
                            setError("Each payment amount must be greater than ₦0.");
                            return;
                        }
                        payments.push({
                            accountId: p.accountId,
                            amountKobo: p.amountKobo,
                        });
                    }
                }
            }

            payloadStops.push({
                items,
                fundingMode: stop.fundingMode,
                payments,
                supplierId:
                    stop.supplierMode === "EXISTING" && stop.supplierId
                        ? stop.supplierId
                        : null,
                newSupplierName:
                    stop.supplierMode === "NEW" && stop.newSupplierName.trim()
                        ? stop.newSupplierName.trim()
                        : null,
                dueDate: stop.dueDate ? new Date(`${stop.dueDate}T12:00:00`) : null,
                note: stop.note.trim() || null,
            });
        }

        const wbKobo = waybillAmountKobo ?? 0;
        const occurredAt =
            occurredDate && occurredDate !== today
                ? new Date(`${occurredDate}T12:00:00`)
                : undefined;

        startTransition(async () => {
            const res = await restockBatchAction({
                stops: payloadStops,
                waybill: {
                    amountKobo: wbKobo,
                    paymentMode: effectiveWaybillMode,
                    accountId:
                        effectiveWaybillMode === "PAID_SEPARATELY" && wbKobo > 0
                            ? waybillAccountId || null
                            : null,
                },
                occurredAt,
            });

            if (!res.ok) {
                setError(getActionErrorMessage(res));
                return;
            }

            toast.success(`Added ${preview.grandTotalUnits} items to stock`);
            onSuccess?.();
            onClose();
        });
    }

    if (availableVariants.length === 0) {
        return (
            <div className="rounded-xl border border-border bg-secondary/40 p-5 text-center text-sm text-muted-foreground">
                No items with stock counts yet. Add a physical item and turn on stock tracking first.
            </div>
        );
    }

    const submitLabel =
        preview.grandTotalUnits > 0
            ? stops.length > 1 || preview.linePreviews.length > 1
                ? `Save buying trip (${preview.grandTotalUnits} items · ${formatNairaCompact(preview.grandTotalLandedKobo)})`
                : `Add ${preview.grandTotalUnits} items (${formatNairaCompact(preview.grandTotalLandedKobo)})`
            : "Save stock purchase";

    return (
        <form onSubmit={handleSubmit} className="space-y-5">
            {/* Purchase Date */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5">
                <div>
                    <p className="text-xs font-medium text-foreground">
                        Purchase date
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                        Bought it earlier? Choose that date so your payment and amount still owed are recorded on the right day.
                    </p>
                </div>
                <input
                    type="date"
                    max={today}
                    value={occurredDate}
                    onChange={(e) => setOccurredDate(e.target.value)}
                    className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs font-medium text-foreground focus:border-foreground/50 focus:outline-none"
                />
            </div>

            {/* Supplier Stops */}
            <div className="space-y-4">
                {stops.map((stop, stopIndex) => {
                    const stopPayable = preview.stopPayables[stopIndex] ?? 0;
                    const paidSum =
                        stop.fundingMode === "ALREADY_OWNED"
                            ? 0
                            : stop.paymentPreset === "FULL"
                                ? stopPayable
                                : stop.paymentPreset === "CREDIT"
                                    ? 0
                                    : stop.payments.reduce(
                                        (s, p) => s + (p.amountKobo ?? 0),
                                        0,
                                    );
                    const unpaidBalance = Math.max(0, stopPayable - paidSum);
                    const supplierRequired =
                        stop.fundingMode === "RECORD_PAYMENT" && unpaidBalance > 0;

                    return (
                        <div
                            key={stop.key}
                            className="space-y-4 rounded-2xl border border-border bg-card p-4"
                        >
                            {stops.length > 1 && (
                                <div className="flex items-center justify-between border-b border-border pb-2.5">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                        Supplier stop {stopIndex + 1}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => removeStop(stop.key)}
                                        className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Remove stop
                                    </button>
                                </div>
                            )}

                            {/* Line Items */}
                            <div className="space-y-3">
                                {stop.items.map((item, lineIdx) => (
                                    <div
                                        key={item.key}
                                        className="space-y-2.5 rounded-xl border border-border/80 bg-secondary/30 p-3"
                                    >
                                        <div className="flex items-center gap-2">
                                            <select
                                                value={item.variantId}
                                                onChange={(e) => {
                                                    const nextId = e.target.value;
                                                    const picked = variantMap.get(nextId);
                                                    updateStop(stop.key, (s) => ({
                                                        ...s,
                                                        items: s.items.map((l) =>
                                                            l.key === item.key
                                                                ? {
                                                                    ...l,
                                                                    variantId: nextId,
                                                                    amountKobo:
                                                                        l.amountKobo ??
                                                                        picked?.costPriceKobo ??
                                                                        null,
                                                                }
                                                                : l,
                                                        ),
                                                    }));
                                                }}
                                                className="w-full rounded-lg border border-input bg-card px-2.5 py-2 text-xs font-medium text-foreground focus:border-foreground/50 focus:outline-none"
                                            >
                                                {availableVariants.map((v) => (
                                                    <option key={v.variantId} value={v.variantId}>
                                                        {formatVariantOptionLabel(v)} (On shelf: {v.stockQuantity})
                                                    </option>
                                                ))}
                                            </select>

                                            {stop.items.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            items: s.items.filter(
                                                                (l) => l.key !== item.key,
                                                            ),
                                                        }))
                                                    }
                                                    aria-label={`Remove item ${lineIdx + 1}`}
                                                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-destructive"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-12 gap-2">
                                            <div className="col-span-4 space-y-1">
                                                <label className="block text-[11px] font-medium text-muted-foreground">
                                                    Qty added
                                                </label>
                                                <QuantityInput
                                                    min={1}
                                                    value={item.quantity}
                                                    onChange={(value) =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            items: s.items.map((l) =>
                                                                l.key === item.key
                                                                    ? { ...l, quantity: value }
                                                                    : l,
                                                            ),
                                                        }))
                                                    }
                                                    className="money w-full rounded-lg border border-input bg-card px-2.5 py-2 text-sm font-semibold text-foreground focus:border-foreground/50 focus:outline-none"
                                                />
                                            </div>

                                            <div className="col-span-8 space-y-1">
                                                <div className="flex items-center justify-between">
                                                    <label className="text-[11px] font-medium text-muted-foreground">
                                                        {item.costInputMode === "UNIT_COST"
                                                            ? "What you paid per item"
                                                            : "Total for this line"}
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateStop(stop.key, (s) => ({
                                                                ...s,
                                                                items: s.items.map((l) =>
                                                                    l.key === item.key
                                                                        ? {
                                                                            ...l,
                                                                            costInputMode:
                                                                                l.costInputMode === "UNIT_COST"
                                                                                    ? "BATCH_TOTAL"
                                                                                    : "UNIT_COST",
                                                                        }
                                                                        : l,
                                                                ),
                                                            }))
                                                        }
                                                        className="text-[11px] font-medium text-accent-foreground hover:underline"
                                                    >
                                                        Switch to{" "}
                                                        {item.costInputMode === "UNIT_COST"
                                                            ? "batch total"
                                                            : "per item"}
                                                    </button>
                                                </div>
                                                <NairaInput
                                                    valueKobo={item.amountKobo}
                                                    onChangeKobo={(kobo) =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            items: s.items.map((l) =>
                                                                l.key === item.key
                                                                    ? { ...l, amountKobo: kobo }
                                                                    : l,
                                                            ),
                                                        }))
                                                    }
                                                    placeholder="0"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}

                                <button
                                    type="button"
                                    onClick={() =>
                                        updateStop(stop.key, (s) => ({
                                            ...s,
                                            items: [...s.items, makeEmptyLine(null)],
                                        }))
                                    }
                                    className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground hover:underline"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add another item from this supplier
                                </button>
                            </div>

                            {/* Funding Mode */}
                            <div className="space-y-3 border-t border-border pt-3">
                                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-secondary p-1">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateStop(stop.key, (s) => ({
                                                ...s,
                                                fundingMode: "RECORD_PAYMENT",
                                            }))
                                        }
                                        className={[
                                            "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                                            stop.fundingMode === "RECORD_PAYMENT"
                                                ? "bg-card text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground",
                                        ].join(" ")}
                                    >
                                        Record payment / credit
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            updateStop(stop.key, (s) => ({
                                                ...s,
                                                fundingMode: "ALREADY_OWNED",
                                            }))
                                        }
                                        className={[
                                            "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                                            stop.fundingMode === "ALREADY_OWNED"
                                                ? "bg-card text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground",
                                        ].join(" ")}
                                    >
                                        Don&apos;t touch bank balance
                                    </button>
                                </div>

                                {stop.fundingMode === "RECORD_PAYMENT" && (
                                    <div className="space-y-3">
                                        {/* Payment status pills */}
                                        <div className="grid grid-cols-3 gap-1.5">
                                            {(
                                                [
                                                    { id: "FULL", label: "Paid in full" },
                                                    { id: "PART", label: "Part / split" },
                                                    { id: "CREDIT", label: "Pay later" },
                                                ] as const
                                            ).map((pill) => (
                                                <button
                                                    key={pill.id}
                                                    type="button"
                                                    onClick={() =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            paymentPreset: pill.id,
                                                            payments:
                                                                pill.id === "PART" && s.payments.length === 0
                                                                    ? [
                                                                        {
                                                                            key: uid(),
                                                                            accountId: defaultAccountId,
                                                                            amountKobo: stopPayable,
                                                                        },
                                                                    ]
                                                                    : s.payments,
                                                        }))
                                                    }
                                                    className={[
                                                        "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                                                        stop.paymentPreset === pill.id
                                                            ? "border-foreground bg-foreground text-primary-foreground"
                                                            : "border-border bg-card text-foreground hover:bg-secondary",
                                                    ].join(" ")}
                                                >
                                                    {pill.label}
                                                </button>
                                            ))}
                                        </div>

                                        {/* Paid in Full -> single account selector */}
                                        {stop.paymentPreset === "FULL" && stopPayable > 0 && (
                                            <div className="space-y-1">
                                                <label className="block text-[11px] font-medium text-muted-foreground">
                                                    Paid from account ({formatNairaCompact(stopPayable)})
                                                </label>
                                                <select
                                                    value={stop.payments[0]?.accountId ?? defaultAccountId}
                                                    onChange={(e) =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            payments: [
                                                                {
                                                                    key: s.payments[0]?.key ?? uid(),
                                                                    accountId: e.target.value,
                                                                    amountKobo: stopPayable,
                                                                },
                                                            ],
                                                        }))
                                                    }
                                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground"
                                                >
                                                    {accounts.length === 0 && (
                                                        <option value="">No active accounts</option>
                                                    )}
                                                    {accounts.map((acc) => (
                                                        <option key={acc.id} value={acc.id}>
                                                            {acc.name}
                                                            {acc.bankName ? ` · ${acc.bankName}` : ""}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        )}

                                        {/* Part / Split Payments */}
                                        {stop.paymentPreset === "PART" && (
                                            <div className="space-y-2">
                                                {stop.payments.map((payment) => (
                                                    <div
                                                        key={payment.key}
                                                        className="flex items-center gap-2"
                                                    >
                                                        <select
                                                            value={payment.accountId}
                                                            onChange={(e) =>
                                                                updateStop(stop.key, (s) => ({
                                                                    ...s,
                                                                    payments: s.payments.map((p) =>
                                                                        p.key === payment.key
                                                                            ? { ...p, accountId: e.target.value }
                                                                            : p,
                                                                    ),
                                                                }))
                                                            }
                                                            className="w-1/2 rounded-lg border border-input bg-card px-2.5 py-2 text-xs font-medium text-foreground"
                                                        >
                                                            {accounts.map((acc) => (
                                                                <option key={acc.id} value={acc.id}>
                                                                    {acc.name}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <div className="flex-1">
                                                            <NairaInput
                                                                valueKobo={payment.amountKobo}
                                                                onChangeKobo={(kobo) =>
                                                                    updateStop(stop.key, (s) => ({
                                                                        ...s,
                                                                        payments: s.payments.map((p) =>
                                                                            p.key === payment.key
                                                                                ? { ...p, amountKobo: kobo }
                                                                                : p,
                                                                        ),
                                                                    }))
                                                                }
                                                                placeholder="Amount paid"
                                                            />
                                                        </div>
                                                        {stop.payments.length > 1 && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    updateStop(stop.key, (s) => ({
                                                                        ...s,
                                                                        payments: s.payments.filter(
                                                                            (p) => p.key !== payment.key,
                                                                        ),
                                                                    }))
                                                                }
                                                                className="rounded-lg p-1.5 text-muted-foreground hover:text-destructive"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                ))}

                                                <div className="flex items-center justify-between text-[11px]">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            updateStop(stop.key, (s) => ({
                                                                ...s,
                                                                payments: [
                                                                    ...s.payments,
                                                                    {
                                                                        key: uid(),
                                                                        accountId: defaultAccountId,
                                                                        amountKobo: unpaidBalance > 0 ? unpaidBalance : null,
                                                                    },
                                                                ],
                                                            }))
                                                        }
                                                        className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                                                    >
                                                        <Plus className="h-3 w-3" />
                                                        Split across another account
                                                    </button>
                                                    <span className="money text-muted-foreground">
                                                        Still to pay:{" "}
                                                        <strong className="text-foreground">
                                                            {formatNairaCompact(unpaidBalance)}
                                                        </strong>
                                                    </span>
                                                </div>
                                            </div>
                                        )}

                                        {/* Supplier Picker (Required if unpaid balance > 0) */}
                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between">
                                                <label className="text-[11px] font-medium text-muted-foreground">
                                                    Who did you buy from?{" "}
                                                    {supplierRequired ? (
                                                        <span className="text-destructive">* required for balance</span>
                                                    ) : (
                                                        "(optional)"
                                                    )}
                                                </label>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            supplierMode:
                                                                s.supplierMode === "EXISTING" ? "NEW" : "EXISTING",
                                                        }))
                                                    }
                                                    className="text-[11px] font-medium text-accent-foreground hover:underline"
                                                >
                                                    {stop.supplierMode === "EXISTING"
                                                        ? "+ Add a new seller"
                                                        : "Choose saved seller"}
                                                </button>
                                            </div>

                                            {stop.supplierMode === "EXISTING" ? (
                                                <select
                                                    value={stop.supplierId}
                                                    onChange={(e) =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            supplierId: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground"
                                                >
                                                    <option value="">Choose a seller</option>
                                                    {suppliers.map((sup) => (
                                                        <option key={sup.id} value={sup.id}>
                                                            {sup.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <input
                                                    type="text"
                                                    value={stop.newSupplierName}
                                                    onChange={(e) =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            newSupplierName: e.target.value,
                                                        }))
                                                    }
                                                    placeholder="e.g. Alhaja Cosmetics Balogun"
                                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                                                />
                                            )}
                                        </div>

                                        {unpaidBalance > 0 && (
                                            <div className="space-y-1">
                                                <label className="block text-[11px] font-medium text-muted-foreground">
                                                    Payment due date (optional)
                                                </label>
                                                <input
                                                    type="date"
                                                    value={stop.dueDate}
                                                    onChange={(e) =>
                                                        updateStop(stop.key, (s) => ({
                                                            ...s,
                                                            dueDate: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full rounded-lg border border-input bg-card px-3 py-1.5 text-xs text-foreground"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}

                                <input
                                    type="text"
                                    value={stop.note}
                                    onChange={(e) =>
                                        updateStop(stop.key, (s) => ({
                                            ...s,
                                            note: e.target.value,
                                        }))
                                    }
                                    placeholder="Optional note (e.g. Trade Fair batch, receipt #14)"
                                    className="w-full rounded-lg border border-input bg-card px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                                />
                            </div>
                        </div>
                    );
                })}

                <button
                    type="button"
                    onClick={addSupplierStop}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-secondary/40 hover:text-foreground"
                >
                    <Plus className="h-3.5 w-3.5" />
                    Add another seller to this buying trip
                </button>
            </div>

            {/* Shared delivery and transport fee */}
            <div className="space-y-3 rounded-2xl border border-border bg-secondary/30 p-4">
                <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-muted-foreground" />
                    <div>
                        <p className="text-xs font-semibold text-foreground">
                            Delivery / transport fee{" "}
                            <span className="font-normal text-muted-foreground">
                                (optional)
                            </span>
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            We’ll share this fee across the items you bought, so each item’s cost includes delivery.
                        </p>
                        <QuickTip className="mt-1">
                            Adding delivery helps VendorDesk show a more useful
                            item cost and profit estimate later.
                        </QuickTip>
                    </div>
                </div>

                <NairaInput
                    valueKobo={waybillAmountKobo}
                    onChangeKobo={setWaybillAmountKobo}
                    placeholder="0"
                />

                {(waybillAmountKobo ?? 0) > 0 && (
                    <div className="space-y-2.5 pt-1">
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                            {(
                                [
                                    {
                                        id: "PAID_SEPARATELY",
                                        label: "Paid separately",
                                        disabled: false,
                                    },
                                    {
                                        id: "INCLUDED_WITH_SUPPLIER",
                                        label: "Add to amount owed",
                                        disabled: stops.length > 1,
                                    },
                                    {
                                        id: "ALREADY_OWNED",
                                        label: "Already paid outside VendorDesk",
                                        disabled: false,
                                    },
                                ] as const
                            ).map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    disabled={opt.disabled}
                                    onClick={() => setWaybillPaymentMode(opt.id)}
                                    className={[
                                        "rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-40",
                                        effectiveWaybillMode === opt.id
                                            ? "border-foreground bg-foreground text-primary-foreground"
                                            : "border-border bg-card text-foreground hover:bg-secondary",
                                    ].join(" ")}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>

                        {effectiveWaybillMode === "PAID_SEPARATELY" && (
                            <select
                                value={waybillAccountId}
                                onChange={(e) => setWaybillAccountId(e.target.value)}
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground"
                            >
                                {accounts.map((acc) => (
                                    <option key={acc.id} value={acc.id}>
                                        Delivery fee paid from: {acc.name}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                )}
            </div>

            {/* Plain-English "What Happens When You Save" Receipt */}
            {preview.linePreviews.length > 0 && (
                <div className="space-y-2.5 rounded-2xl border border-border bg-secondary/40 p-4">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground">
                            What happens when you save
                        </span>
                        <span className="money text-xs font-semibold text-foreground">
                            Total: {formatNairaCompact(preview.grandTotalLandedKobo)}
                        </span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                        {preview.linePreviews.map((line) => (
                            <li key={line.lineKey} className="leading-relaxed">
                                <span className="font-medium text-foreground">
                                    {line.variant
                                        ? formatVariantOptionLabel(line.variant)
                                        : "Item"}
                                    :
                                </span>{" "}
                                Shelf goes{" "}
                                <span className="money font-medium text-foreground">
                                    {line.prevQty} → {line.newQty}
                                </span>{" "}
                                (+{line.quantity}). Cost per item updates{" "}
                                <span className="money font-medium text-foreground">
                                    {line.prevCostKobo !== null
                                        ? formatNairaCompact(line.prevCostKobo)
                                        : "Not set"}{" "}
                                    → {formatNairaCompact(line.newCostKobo)}
                                </span>
                                {line.allocatedWaybillKobo > 0
                                    ? " (delivery fee included)"
                                    : ""}
                                .
                            </li>
                        ))}

                        {moneySummary.debits.length > 0 && (
                            <li className="leading-relaxed">
                                <span className="font-medium text-foreground">
                                    Money out:
                                </span>{" "}
                                {moneySummary.debits.map((debit, index) => (
                                    <span key={`${debit.label}-${index}`}>
                                        {index > 0 ? ", " : ""}
                                        <span className="money font-medium text-foreground">
                                            {formatNairaCompact(debit.amountKobo)}
                                        </span>{" "}
                                        from{" "}
                                        <span className="font-medium text-foreground">
                                            {debit.label}
                                        </span>
                                    </span>
                                ))}
                                .
                            </li>
                        )}

                        {moneySummary.credits.length > 0 && (
                            <li className="leading-relaxed">
                                <span className="font-medium text-foreground">
                                    Balance owed:
                                </span>{" "}
                                {moneySummary.credits.map((credit, index) => (
                                    <span
                                        key={`${credit.supplierName}-${index}`}
                                    >
                                        {index > 0 ? ", " : ""}
                                        <span className="money font-medium text-foreground">
                                            {formatNairaCompact(credit.amountKobo)}
                                        </span>{" "}
                                        saved under{" "}
                                        <span className="font-medium text-foreground">
                                            {credit.supplierName}
                                        </span>
                                    </span>
                                ))}{" "}
                                so you remember to pay later.
                            </li>
                        )}

                        {moneySummary.debits.length === 0 &&
                            moneySummary.credits.length === 0 && (
                                <li className="leading-relaxed">
                                    <span className="font-medium text-foreground">
                                        Money:
                                    </span>{" "}
                                    Your bank and cash balances won&apos;t change.
                                </li>
                            )}
                    </ul>
                </div>
            )}

            {error && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    {error}
                </p>
            )}

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 pt-2">
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isPending}
                    className="rounded-lg border border-border bg-card px-4 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={isPending || preview.grandTotalUnits <= 0}
                    className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                    {isPending ? "Saving..." : submitLabel}
                </button>
            </div>
        </form>
    );
}