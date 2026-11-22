"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { adjustStockAction } from "../actions";
import {
    MOVEMENT_REASON_META,
    type InventoryMovementReason,
} from "../constants";
import { getActionErrorMessage } from "@/shared/lib/formatters";
import { SlideOverSheet } from "./slide-over-sheet";

export type AdjustableVariantTarget = {
    variantId: string;
    productName: string;
    variantLabel: string;
    isDefault: boolean;
    unit: string | null;
    stockQuantity: number;
    reservedQuantity: number;
};

type AdjustmentReason =
    | "MANUAL_ADJUSTMENT"
    | "DAMAGE"
    | "PROMO_GIFT"
    | "THEFT_LOSS"
    | "RETURN";

const ADJUSTMENT_REASONS: AdjustmentReason[] = [
    "MANUAL_ADJUSTMENT",
    "DAMAGE",
    "PROMO_GIFT",
    "THEFT_LOSS",
    "RETURN",
];

type AdjustStockSheetProps = {
    open: boolean;
    onClose: () => void;
    target: AdjustableVariantTarget | null;
    onSuccess?: () => void;
};

export function AdjustStockSheet({
    open,
    onClose,
    target,
    onSuccess,
}: AdjustStockSheetProps) {
    const title = target
        ? target.isDefault
            ? `Fix count · ${target.productName}`
            : `Fix count · ${target.productName} (${target.variantLabel})`
        : "Fix shelf count";

    return (
        <SlideOverSheet
            open={open && target !== null}
            onClose={onClose}
            title={title}
            subtitle="Update shelf stock without touching your bank balance."
            width="md"
        >
            {open && target ? (
                <AdjustStockForm
                    key={target.variantId}
                    target={target}
                    onClose={onClose}
                    onSuccess={onSuccess}
                />
            ) : null}
        </SlideOverSheet>
    );
}

function AdjustStockForm({
    target,
    onClose,
    onSuccess,
}: {
    target: AdjustableVariantTarget;
    onClose: () => void;
    onSuccess?: () => void;
}) {
    const [mode, setMode] = useState<"SET_COUNT" | "DELTA">("SET_COUNT");
    const [reason, setReason] = useState<AdjustmentReason>("MANUAL_ADJUSTMENT");
    const [actualCountInput, setActualCountInput] = useState<string>(
        String(target.stockQuantity),
    );
    const [deltaQtyInput, setDeltaQtyInput] = useState<string>("1");
    const [deltaSign, setDeltaSign] = useState<1 | -1>(-1);
    const [note, setNote] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();

    const reasonMeta = MOVEMENT_REASON_META[reason as InventoryMovementReason];

    // Effective signed change & resulting shelf count
    const parsedActual = Number.parseInt(actualCountInput, 10);
    const parsedDeltaAbs = Number.parseInt(deltaQtyInput, 10);

    let effectiveSign: 1 | -1 = deltaSign;
    if (reasonMeta.direction === "IN") effectiveSign = 1;
    if (reasonMeta.direction === "OUT") effectiveSign = -1;

    const validActual = Number.isInteger(parsedActual) && parsedActual >= 0;
    const validDelta = Number.isInteger(parsedDeltaAbs) && parsedDeltaAbs > 0;

    const computedDelta =
        mode === "SET_COUNT"
            ? validActual
                ? parsedActual - target.stockQuantity
                : null
            : validDelta
                ? parsedDeltaAbs * effectiveSign
                : null;

    const nextStockQuantity =
        computedDelta !== null ? target.stockQuantity + computedDelta : null;

    const belowReserved =
        nextStockQuantity !== null &&
        nextStockQuantity < target.reservedQuantity;

    const unitSuffix = target.unit ? ` ${target.unit}` : "";

    function handleReasonChange(nextReason: AdjustmentReason) {
        setReason(nextReason);
        const meta = MOVEMENT_REASON_META[nextReason];
        if (meta.direction === "OUT") setDeltaSign(-1);
        if (meta.direction === "IN") setDeltaSign(1);
    }

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);

        if (mode === "SET_COUNT") {
            if (!validActual) {
                setError("Enter a valid shelf count (0 or more).");
                return;
            }
            if (parsedActual === target.stockQuantity) {
                setError("The count matches what is already recorded.");
                return;
            }
        } else {
            if (!validDelta) {
                setError("Enter how many units to add or remove (at least 1).");
                return;
            }
            if (nextStockQuantity !== null && nextStockQuantity < 0) {
                setError("Shelf stock cannot go below 0.");
                return;
            }
        }

        startTransition(async () => {
            const res = await adjustStockAction({
                variantId: target.variantId,
                mode,
                quantity:
                    mode === "SET_COUNT"
                        ? parsedActual
                        : parsedDeltaAbs * effectiveSign,
                reason,
                note: note.trim() || null,
            });

            if (!res.ok) {
                setError(getActionErrorMessage(res));
                return;
            }

            toast.success("Shelf count updated");
            if (
                "warnings" in res.data &&
                Array.isArray(res.data.warnings) &&
                res.data.warnings.length > 0
            ) {
                for (const warning of res.data.warnings) {
                    toast.warning(String(warning));
                }
            }
            onSuccess?.();
            onClose();
        });
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-5">
            {/* Current Shelf Snapshot */}
            <div className="rounded-xl border border-border bg-secondary/50 px-4 py-3">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Currently recorded on shelf</span>
                    <span className="money text-sm font-semibold text-foreground">
                        {target.stockQuantity}
                        {unitSuffix}
                    </span>
                </div>
                {target.reservedQuantity > 0 && (
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                        <span>Held for unpaid orders</span>
                        <span className="money font-medium text-warning">
                            {target.reservedQuantity}
                            {unitSuffix}
                        </span>
                    </div>
                )}
            </div>

            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-secondary p-1">
                <button
                    type="button"
                    onClick={() => setMode("SET_COUNT")}
                    className={[
                        "rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                        mode === "SET_COUNT"
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                >
                    Set actual count
                </button>
                <button
                    type="button"
                    onClick={() => setMode("DELTA")}
                    className={[
                        "rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                        mode === "DELTA"
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                    ].join(" ")}
                >
                    Add / remove units
                </button>
            </div>

            {/* Reason Picker */}
            <div className="space-y-1.5">
                <label className="block text-xs font-medium text-foreground">
                    Why are you changing this count?
                </label>
                <div className="grid grid-cols-1 gap-1.5">
                    {ADJUSTMENT_REASONS.map((r) => {
                        const meta = MOVEMENT_REASON_META[r];
                        const selected = reason === r;
                        return (
                            <button
                                key={r}
                                type="button"
                                onClick={() => handleReasonChange(r)}
                                className={[
                                    "flex flex-col rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                                    selected
                                        ? "border-foreground bg-secondary/70"
                                        : "border-border bg-card hover:bg-secondary/40",
                                ].join(" ")}
                            >
                                <span className="text-xs font-semibold text-foreground">
                                    {meta.label}
                                </span>
                                <span className="mt-0.5 text-[11px] text-muted-foreground">
                                    {meta.helperText}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Quantity Input */}
            {mode === "SET_COUNT" ? (
                <div className="space-y-1.5">
                    <label
                        htmlFor="adjust-actual-count"
                        className="block text-xs font-medium text-foreground"
                    >
                        How many do you physically see on the shelf right now?
                    </label>
                    <input
                        id="adjust-actual-count"
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={actualCountInput}
                        onChange={(e) => setActualCountInput(e.target.value)}
                        className="money w-full rounded-lg border border-input bg-card px-3 py-2.5 text-base font-semibold text-foreground focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                    />
                </div>
            ) : (
                <div className="space-y-1.5">
                    <label
                        htmlFor="adjust-delta-qty"
                        className="block text-xs font-medium text-foreground"
                    >
                        {effectiveSign === 1
                            ? "How many units are you adding?"
                            : "How many units are you removing?"}
                    </label>
                    <div className="flex items-center gap-2">
                        {reasonMeta.direction === "EITHER" && (
                            <div className="flex rounded-lg border border-border bg-secondary p-0.5">
                                <button
                                    type="button"
                                    onClick={() => setDeltaSign(-1)}
                                    className={[
                                        "flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium",
                                        deltaSign === -1
                                            ? "bg-card text-destructive shadow-xs"
                                            : "text-muted-foreground",
                                    ].join(" ")}
                                >
                                    <Minus className="h-3.5 w-3.5" />
                                    Remove
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setDeltaSign(1)}
                                    className={[
                                        "flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium",
                                        deltaSign === 1
                                            ? "bg-card text-success shadow-xs"
                                            : "text-muted-foreground",
                                    ].join(" ")}
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add
                                </button>
                            </div>
                        )}
                        <input
                            id="adjust-delta-qty"
                            type="number"
                            min={1}
                            step={1}
                            inputMode="numeric"
                            value={deltaQtyInput}
                            onChange={(e) => setDeltaQtyInput(e.target.value)}
                            className="money w-full rounded-lg border border-input bg-card px-3 py-2 text-base font-semibold text-foreground focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                        />
                    </div>
                </div>
            )}

            {/* Live Before -> After Preview */}
            {computedDelta !== null && nextStockQuantity !== null && (
                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs">
                    <span className="text-muted-foreground">New shelf count</span>
                    <span className="money font-semibold text-foreground">
                        {target.stockQuantity} → {nextStockQuantity}
                        {unitSuffix}{" "}
                        <span
                            className={
                                computedDelta > 0
                                    ? "text-success"
                                    : computedDelta < 0
                                        ? "text-destructive"
                                        : "text-muted-foreground"
                            }
                        >
                            ({computedDelta > 0 ? `+${computedDelta}` : computedDelta})
                        </span>
                    </span>
                </div>
            )}

            {/* Reserved Stock Warning */}
            {belowReserved && (
                <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-xs text-foreground">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                    <p>
                        <span className="font-semibold">
                            {nextStockQuantity} on shelf
                        </span>{" "}
                        is below the{" "}
                        <span className="font-semibold">
                            {target.reservedQuantity} held
                        </span>{" "}
                        for open orders. You can still save the true shelf count.
                    </p>
                </div>
            )}

            {/* Optional Note */}
            <div className="space-y-1.5">
                <label
                    htmlFor="adjust-note"
                    className="block text-xs font-medium text-foreground"
                >
                    Note <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                    id="adjust-note"
                    type="text"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Sent 2 bottles to @influencer, or Sunday count"
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                />
            </div>

            {error && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    {error}
                </p>
            )}

            {/* Actions */}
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
                    disabled={isPending || computedDelta === null || computedDelta === 0}
                    className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                    {isPending ? "Saving..." : "Save shelf count"}
                </button>
            </div>
        </form>
    );
}