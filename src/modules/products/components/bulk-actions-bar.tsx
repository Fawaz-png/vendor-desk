"use client";

import { useState, useTransition } from "react";
import { CheckSquare, FolderInput, Percent, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { bulkUpdateProductsAction } from "../actions";
import type { ProductStatus } from "../constants";
import { getActionErrorMessage } from "@/shared/lib/formatters";
import { NairaInput } from "@/shared/components/naira-input";
import type { CategoryOption } from "./product-form-sheet";

type BulkActionsBarProps = {
    selectedIds: string[];
    categories: CategoryOption[];
    onClearSelection: () => void;
    onComplete: () => void;
};

type ActivePanel = null | "STATUS" | "CATEGORY" | "PRICE";

export function BulkActionsBar({
    selectedIds,
    categories,
    onClearSelection,
    onComplete,
}: BulkActionsBarProps) {
    const [panel, setPanel] = useState<ActivePanel>(null);
    const [status, setStatus] = useState<ProductStatus>("ACTIVE");
    const [categoryId, setCategoryId] = useState<string>("");
    const [priceMode, setPriceMode] = useState<"PERCENT" | "FIXED_KOBO">(
        "PERCENT",
    );
    const [percentInput, setPercentInput] = useState("10");
    const [fixedDeltaKobo, setFixedDeltaKobo] = useState<number | null>(null);
    const [isPending, startTransition] = useTransition();

    if (selectedIds.length === 0) return null;

    function runStatusUpdate() {
        startTransition(async () => {
            const res = await bulkUpdateProductsAction({
                operation: "SET_STATUS",
                productIds: selectedIds,
                status,
            });
            if (!res.ok) {
                toast.error(getActionErrorMessage(res));
                return;
            }
            toast.success(
                `Updated ${selectedIds.length} item${selectedIds.length > 1 ? "s" : ""}`,
            );
            setPanel(null);
            onComplete();
        });
    }

    function runCategoryUpdate() {
        startTransition(async () => {
            const res = await bulkUpdateProductsAction({
                operation: "SET_CATEGORY",
                productIds: selectedIds,
                categoryId: categoryId || null,
            });
            if (!res.ok) {
                toast.error(getActionErrorMessage(res));
                return;
            }
            toast.success(
                `Changed the group for ${selectedIds.length} item${selectedIds.length > 1 ? "s" : ""}`,
            );
            setPanel(null);
            onComplete();
        });
    }

    function runPriceUpdate() {
        let delta: number;
        if (priceMode === "PERCENT") {
            const parsed = Number.parseFloat(percentInput);
            if (!Number.isFinite(parsed) || parsed === 0 || parsed <= -100) {
                toast.error("Enter a valid percentage (e.g. 10 or -15).");
                return;
            }
            delta = parsed;
        } else {
            if (fixedDeltaKobo === null || fixedDeltaKobo === 0) {
                toast.error("Enter a non-zero Naira adjustment.");
                return;
            }
            delta = fixedDeltaKobo;
        }

        startTransition(async () => {
            const res = await bulkUpdateProductsAction({
                operation: "ADJUST_PRICE",
                productIds: selectedIds,
                mode: priceMode,
                delta,
            });
            if (!res.ok) {
                toast.error(getActionErrorMessage(res));
                return;
            }
            toast.success(
                `Updated prices for ${selectedIds.length} item${selectedIds.length > 1 ? "s" : ""}`,
            );
            setPanel(null);
            onComplete();
        });
    }

    return (
        <div className="no-print fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 mx-auto max-h-[calc(100dvh-6rem)] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto sm:bottom-4">
            <div className="rounded-2xl border border-foreground/15 bg-foreground px-4 py-3 text-primary-foreground shadow-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                        <CheckSquare className="h-4 w-4 text-primary-foreground/80" />
                        <span>
                            {selectedIds.length} selected
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() =>
                                setPanel((p) => (p === "STATUS" ? null : "STATUS"))
                            }
                            className={[
                                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                                panel === "STATUS"
                                    ? "bg-primary-foreground text-foreground"
                                    : "bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/20",
                            ].join(" ")}
                        >
                            <Tag className="h-3.5 w-3.5" />
                            Status
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                setPanel((p) =>
                                    p === "CATEGORY" ? null : "CATEGORY",
                                )
                            }
                            className={[
                                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                                panel === "CATEGORY"
                                    ? "bg-primary-foreground text-foreground"
                                    : "bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/20",
                            ].join(" ")}
                        >
                            <FolderInput className="h-3.5 w-3.5" />
                            Category
                        </button>

                        <button
                            type="button"
                            onClick={() =>
                                setPanel((p) => (p === "PRICE" ? null : "PRICE"))
                            }
                            className={[
                                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                                panel === "PRICE"
                                    ? "bg-primary-foreground text-foreground"
                                    : "bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/20",
                            ].join(" ")}
                        >
                            <Percent className="h-3.5 w-3.5" />
                            Adjust price
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setPanel(null);
                                onClearSelection();
                            }}
                            aria-label="Clear selection"
                            className="ml-1 rounded-lg p-1.5 text-primary-foreground/70 hover:bg-primary-foreground/10 hover:text-primary-foreground"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                {/* Expandable Sub-Panel */}
                {panel === "STATUS" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-primary-foreground/15 pt-3">
                        <select
                            value={status}
                            onChange={(e) =>
                                setStatus(e.target.value as ProductStatus)
                            }
                            className="flex-1 rounded-lg bg-card px-3 py-1.5 text-xs font-medium text-foreground"
                        >
                            <option value="ACTIVE">Show in shop</option>
                            <option value="DRAFT">Keep as draft</option>
                            <option value="ARCHIVED">Archive items</option>
                        </select>
                        <button
                            type="button"
                            disabled={isPending}
                            onClick={runStatusUpdate}
                            className="rounded-lg bg-primary-foreground px-3.5 py-1.5 text-xs font-semibold text-foreground disabled:opacity-50"
                        >
                            {isPending ? "Applying..." : "Apply"}
                        </button>
                    </div>
                )}

                {panel === "CATEGORY" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-primary-foreground/15 pt-3">
                        <select
                            value={categoryId}
                            onChange={(e) => setCategoryId(e.target.value)}
                            className="flex-1 rounded-lg bg-card px-3 py-1.5 text-xs font-medium text-foreground"
                        >
                            <option value="">Remove category</option>
                            {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            disabled={isPending}
                            onClick={runCategoryUpdate}
                            className="rounded-lg bg-primary-foreground px-3.5 py-1.5 text-xs font-semibold text-foreground disabled:opacity-50"
                        >
                            {isPending ? "Moving..." : "Move"}
                        </button>
                    </div>
                )}

                {panel === "PRICE" && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-primary-foreground/15 pt-3">
                        <div className="flex rounded-lg bg-primary-foreground/10 p-0.5 text-xs">
                            <button
                                type="button"
                                onClick={() => setPriceMode("PERCENT")}
                                className={[
                                    "rounded-md px-2.5 py-1 font-medium",
                                    priceMode === "PERCENT"
                                        ? "bg-primary-foreground text-foreground"
                                        : "text-primary-foreground/80",
                                ].join(" ")}
                            >
                                % Change
                            </button>
                            <button
                                type="button"
                                onClick={() => setPriceMode("FIXED_KOBO")}
                                className={[
                                    "rounded-md px-2.5 py-1 font-medium",
                                    priceMode === "FIXED_KOBO"
                                        ? "bg-primary-foreground text-foreground"
                                        : "text-primary-foreground/80",
                                ].join(" ")}
                            >
                                ± ₦ Amount
                            </button>
                        </div>

                        {priceMode === "PERCENT" ? (
                            <div className="relative flex-1">
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    maxLength={8}
                                    value={percentInput}
                                    onChange={(e) =>
                                        setPercentInput(e.target.value)
                                    }
                                    placeholder="10 or -15"
                                    className="money w-full rounded-lg bg-card px-3 py-1.5 pr-7 text-xs font-medium text-foreground"
                                />
                                <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                    %
                                </span>
                            </div>
                        ) : (
                            <div className="flex-1 text-foreground">
                                <NairaInput
                                    compact
                                    allowNegative
                                    valueKobo={fixedDeltaKobo}
                                    onChangeKobo={setFixedDeltaKobo}
                                    placeholder="500 or -500"
                                />
                            </div>
                        )}

                        <button
                            type="button"
                            disabled={isPending}
                            onClick={runPriceUpdate}
                            className="rounded-lg bg-primary-foreground px-3.5 py-1.5 text-xs font-semibold text-foreground disabled:opacity-50"
                        >
                            {isPending ? "Updating..." : "Update prices"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}