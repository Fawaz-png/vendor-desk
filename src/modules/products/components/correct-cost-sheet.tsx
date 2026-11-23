"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
    formatNairaCompact,
    getActionErrorMessage,
} from "@/shared/lib/formatters";
import { correctAverageCostAction } from "../actions";
import { NairaInput } from "@/shared/components/naira-input";
import { SlideOverSheet } from "./slide-over-sheet";

export type CorrectCostTarget = {
    variantId: string;
    productName: string;
    variantLabel: string;
    isDefault: boolean;
    currentCostKobo: number | null;
};

type CorrectCostSheetProps = {
    open: boolean;
    onClose: () => void;
    target: CorrectCostTarget | null;
    onSuccess?: () => void;
};

export function CorrectCostSheet({
    open,
    onClose,
    target,
    onSuccess,
}: CorrectCostSheetProps) {
    const title = target
        ? target.isDefault
            ? `Update purchase price · ${target.productName}`
            : `Update purchase price · ${target.productName} (${target.variantLabel})`
        : "Update item cost";

    return (
        <SlideOverSheet
            open={open && target !== null}
            onClose={onClose}
            title={title}
            subtitle="Change what this item costs you. This won’t change your stock count or money balance."
            width="md"
        >
            {open && target ? (
                <CorrectCostForm
                    key={target.variantId}
                    target={target}
                    onClose={onClose}
                    onSuccess={onSuccess}
                />
            ) : null}
        </SlideOverSheet>
    );
}

function CorrectCostForm({
    target,
    onClose,
    onSuccess,
}: {
    target: CorrectCostTarget;
    onClose: () => void;
    onSuccess?: () => void;
}) {
    const [newCostKobo, setNewCostKobo] = useState<number | null>(
        target.currentCostKobo,
    );
    const [reasonNote, setReasonNote] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();

    function handleSubmit(event: React.FormEvent) {
        event.preventDefault();
        setError(null);
        if (reasonNote.trim().length < 3) {
            setError("Add a short reason (at least 3 characters).");
            return;
        }

        startTransition(async () => {
            const result = await correctAverageCostAction({
                variantId: target.variantId,
                newCostPriceKobo: newCostKobo,
                reasonNote: reasonNote.trim(),
            });
            if (!result.ok) {
                setError(getActionErrorMessage(result));
                return;
            }
            toast.success("Purchase price updated");
            onSuccess?.();
            onClose();
        });
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/40 px-4 py-3 text-xs">
                <span className="text-muted-foreground">Current purchase price</span>
                <span className="money font-semibold text-foreground">
                    {target.currentCostKobo !== null
                        ? formatNairaCompact(target.currentCostKobo)
                        : "Not set"}
                </span>
            </div>

            <div className="space-y-1.5">
                <label className="block text-xs font-medium text-foreground">
                    New purchase price per item{" "}
                    <span className="font-normal text-muted-foreground">
                        (leave empty to clear)
                    </span>
                </label>
                <NairaInput
                    autoFocus
                    valueKobo={newCostKobo}
                    onChangeKobo={setNewCostKobo}
                    placeholder="4,200"
                />
            </div>

            <div className="space-y-1.5">
                <label
                    htmlFor="correct-cost-reason"
                    className="block text-xs font-medium text-foreground"
                >
                    Why are you updating this cost?{" "}
                    <span className="text-destructive">*</span>
                </label>
                <input
                    id="correct-cost-reason"
                    type="text"
                    maxLength={500}
                    value={reasonNote}
                    onChange={(event) => setReasonNote(event.target.value)}
                    placeholder="e.g. I checked the supplier’s receipt"
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                />
            </div>

            {error && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    {error}
                </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isPending}
                    className="h-9 cursor-pointer rounded-lg border border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-secondary"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={isPending}
                    className="h-9 cursor-pointer rounded-lg bg-foreground px-4 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                    {isPending ? "Saving..." : "Save cost"}
                </button>
            </div>
        </form>
    );
}
