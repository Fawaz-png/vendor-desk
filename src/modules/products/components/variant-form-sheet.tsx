"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { getActionErrorMessage } from "@/shared/lib/formatters";
import { addVariantAction, updateVariantAction } from "../actions";
import { PRODUCT_TYPE_META, type ProductType } from "../constants";
import type { AddVariantInput, UpdateVariantInput } from "../validators";
import { NairaInput } from "./naira-input";
import { SlideOverSheet } from "./slide-over-sheet";

export type EditableVariantTarget = {
    id: string;
    label: string;
    sku: string | null;
    isDefault: boolean;
    sellingPriceKobo: number;
    compareAtPriceKobo: number | null;
    costPriceKobo: number | null;
    trackStock: boolean;
    allowBackorder: boolean;
    lowStockThreshold: number | null;
    isActive: boolean;
    priceTiers: Array<{
        minQty: number;
        unitPriceKobo: number;
        label: string | null;
    }>;
};

type VariantFormSheetProps = {
    open: boolean;
    onClose: () => void;
    productId: string;
    productType: ProductType;
    isCurrentlySimpleProduct: boolean;
    canViewCosts: boolean;
    initialVariant?: EditableVariantTarget | null;
    onSuccess?: () => void;
};

type DraftTier = {
    key: string;
    minQty: string;
    unitPriceKobo: number | null;
    label: string;
};

function uid(): string {
    return Math.random().toString(36).slice(2, 9);
}

export function VariantFormSheet({
    open,
    onClose,
    productId,
    productType,
    isCurrentlySimpleProduct,
    canViewCosts,
    initialVariant = null,
    onSuccess,
}: VariantFormSheetProps) {
    const isEdit = initialVariant !== null;

    return (
        <SlideOverSheet
            open={open}
            onClose={onClose}
            title={isEdit ? `Edit option · ${initialVariant.label}` : "Add option"}
            subtitle={
                isEdit
                    ? "Update selling price, stock alerts, or bulk pack prices."
                    : "Add another size, shade, scent, or service package."
            }
            width="md"
        >
            {open ? (
                <VariantFormBody
                    key={initialVariant?.id ?? "new-variant"}
                    productId={productId}
                    productType={productType}
                    isCurrentlySimpleProduct={isCurrentlySimpleProduct}
                    canViewCosts={canViewCosts}
                    initialVariant={initialVariant}
                    onClose={onClose}
                    onSuccess={onSuccess}
                />
            ) : null}
        </SlideOverSheet>
    );
}

function VariantFormBody({
    productId,
    productType,
    isCurrentlySimpleProduct,
    canViewCosts,
    initialVariant,
    onClose,
    onSuccess,
}: {
    productId: string;
    productType: ProductType;
    isCurrentlySimpleProduct: boolean;
    canViewCosts: boolean;
    initialVariant: EditableVariantTarget | null;
    onClose: () => void;
    onSuccess?: () => void;
}) {
    const isEdit = initialVariant !== null;
    const supportsStock = PRODUCT_TYPE_META[productType].supportsStock;
    const [label, setLabel] = useState(initialVariant?.label ?? "");
    const [renameDefaultTo, setRenameDefaultTo] = useState("");
    const [sku, setSku] = useState(initialVariant?.sku ?? "");
    const [sellingPriceKobo, setSellingPriceKobo] = useState<number | null>(
        initialVariant?.sellingPriceKobo ?? null,
    );
    const [compareAtPriceKobo, setCompareAtPriceKobo] = useState<number | null>(
        initialVariant?.compareAtPriceKobo ?? null,
    );
    const [costPriceKobo, setCostPriceKobo] = useState<number | null>(null);
    const [openingStockQty, setOpeningStockQty] = useState("0");
    const [trackStock, setTrackStock] = useState(
        initialVariant ? initialVariant.trackStock : supportsStock,
    );
    const [allowBackorder, setAllowBackorder] = useState(
        initialVariant?.allowBackorder ?? false,
    );
    const [lowStockThreshold, setLowStockThreshold] = useState(
        initialVariant?.lowStockThreshold != null
            ? String(initialVariant.lowStockThreshold)
            : "",
    );
    const [isActive, setIsActive] = useState(initialVariant?.isActive ?? true);
    const [priceTiers, setPriceTiers] = useState<DraftTier[]>(() =>
        (initialVariant?.priceTiers ?? []).map((tier) => ({
            key: uid(),
            minQty: String(tier.minQty),
            unitPriceKobo: tier.unitPriceKobo,
            label: tier.label ?? "",
        })),
    );
    const [error, setError] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();

    function handleSubmit(event: React.FormEvent) {
        event.preventDefault();
        setError(null);

        const trimmedLabel = label.trim();
        if (!trimmedLabel) {
            setError("Give this option a name.");
            return;
        }
        if (sellingPriceKobo === null || sellingPriceKobo < 0) {
            setError("Enter a valid selling price.");
            return;
        }

        const parsedThreshold = lowStockThreshold.trim()
            ? Number.parseInt(lowStockThreshold.trim(), 10)
            : null;
        if (
            parsedThreshold !== null &&
            (!Number.isInteger(parsedThreshold) || parsedThreshold < 0)
        ) {
            setError("Low-stock alert must be 0 or more.");
            return;
        }

        const parsedTiers: NonNullable<UpdateVariantInput["priceTiers"]> = [];
        if (productType === "PRODUCT") {
            for (const tier of priceTiers) {
                const minQty = Number.parseInt(tier.minQty, 10);
                if (!Number.isInteger(minQty) || minQty < 2) {
                    setError("Pack minimum quantity must be at least 2.");
                    return;
                }
                if (tier.unitPriceKobo === null || tier.unitPriceKobo < 0) {
                    setError("Enter a valid price for every pack tier.");
                    return;
                }
                parsedTiers.push({
                    minQty,
                    unitPriceKobo: tier.unitPriceKobo,
                    label: tier.label.trim() || null,
                });
            }
        }

        if (isEdit && initialVariant) {
            const payload: UpdateVariantInput = {
                variantId: initialVariant.id,
                label: trimmedLabel,
                sku: productType === "PRODUCT" ? sku.trim() || null : null,
                sellingPriceKobo,
                compareAtPriceKobo: compareAtPriceKobo ?? null,
                trackStock: supportsStock && trackStock,
                allowBackorder: supportsStock && allowBackorder,
                lowStockThreshold:
                    supportsStock && trackStock ? parsedThreshold : null,
                isActive,
                priceTiers: parsedTiers,
            };

            startTransition(async () => {
                const result = await updateVariantAction(payload);
                if (!result.ok) {
                    setError(getActionErrorMessage(result));
                    return;
                }
                toast.success("Option updated");
                onSuccess?.();
                onClose();
            });
            return;
        }

        const parsedOpening = Number.parseInt(openingStockQty || "0", 10);
        if (
            supportsStock &&
            trackStock &&
            (!Number.isInteger(parsedOpening) || parsedOpening < 0)
        ) {
            setError("Opening stock must be 0 or more.");
            return;
        }

        const payload: AddVariantInput = {
            productId,
            label: trimmedLabel,
            sku: productType === "PRODUCT" ? sku.trim() || null : null,
            sellingPriceKobo,
            compareAtPriceKobo: compareAtPriceKobo ?? null,
            costPriceKobo:
                canViewCosts && productType !== "DIGITAL"
                    ? (costPriceKobo ?? null)
                    : null,
            trackStock: supportsStock && trackStock,
            allowBackorder: supportsStock && allowBackorder,
            openingStockQty:
                supportsStock && trackStock ? parsedOpening : 0,
            lowStockThreshold:
                supportsStock && trackStock ? parsedThreshold : null,
            priceTiers: parsedTiers.length > 0 ? parsedTiers : undefined,
            renameDefaultVariantTo:
                isCurrentlySimpleProduct && renameDefaultTo.trim()
                    ? renameDefaultTo.trim()
                    : null,
        };

        startTransition(async () => {
            const result = await addVariantAction(payload);
            if (!result.ok) {
                setError(getActionErrorMessage(result));
                return;
            }
            toast.success(`Option "${trimmedLabel}" added`);
            onSuccess?.();
            onClose();
        });
    }

    const optionPlaceholder =
        productType === "SERVICE"
            ? "e.g. Studio session, Home service"
            : productType === "DIGITAL"
                ? "e.g. PDF only, Full bundle"
                : "e.g. Cherry Red, 100ml, Large";

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            {!isEdit && isCurrentlySimpleProduct && (
                <div className="space-y-1.5 rounded-xl border border-border bg-secondary/40 p-3">
                    <label
                        htmlFor="rename-default-variant"
                        className="block text-xs font-medium text-foreground"
                    >
                        Rename your existing option (optional)
                    </label>
                    <p className="text-[11px] text-muted-foreground">
                        Right now this product has one default option. Give it a
                        clearer name (e.g. &quot;Clear&quot; or &quot;Small&quot;).
                    </p>
                    <input
                        id="rename-default-variant"
                        type="text"
                        maxLength={100}
                        value={renameDefaultTo}
                        onChange={(event) =>
                            setRenameDefaultTo(event.target.value)
                        }
                        placeholder="e.g. Standard / Original"
                        className="w-full rounded-lg border border-input bg-card px-3 py-1.5 text-xs text-foreground"
                    />
                </div>
            )}

            <div className="space-y-1.5">
                <label
                    htmlFor="variant-label"
                    className="block text-xs font-medium text-foreground"
                >
                    Option name <span className="text-destructive">*</span>
                </label>
                <input
                    id="variant-label"
                    type="text"
                    autoFocus
                    maxLength={100}
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder={optionPlaceholder}
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                />
            </div>

            <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-foreground">
                        Selling price <span className="text-destructive">*</span>
                    </label>
                    <NairaInput
                        valueKobo={sellingPriceKobo}
                        onChangeKobo={setSellingPriceKobo}
                        placeholder="8,500"
                    />
                </div>
                <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-foreground">
                        Old price (optional)
                    </label>
                    <NairaInput
                        valueKobo={compareAtPriceKobo}
                        onChangeKobo={setCompareAtPriceKobo}
                        placeholder="10,000"
                    />
                </div>
            </div>

            {!isEdit && canViewCosts && productType !== "DIGITAL" && (
                <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-foreground">
                        Cost per item{" "}
                        <span className="font-normal text-muted-foreground">
                            (optional)
                        </span>
                    </label>
                    <NairaInput
                        valueKobo={costPriceKobo}
                        onChangeKobo={setCostPriceKobo}
                        placeholder="4,200"
                    />
                </div>
            )}

            {productType === "PRODUCT" && (
                <div className="space-y-1.5">
                    <label
                        htmlFor="variant-sku"
                        className="block text-xs font-medium text-foreground"
                    >
                        SKU / code{" "}
                        <span className="font-normal text-muted-foreground">
                            (optional)
                        </span>
                    </label>
                    <input
                        id="variant-sku"
                        type="text"
                        maxLength={64}
                        value={sku}
                        onChange={(event) => setSku(event.target.value)}
                        placeholder="e.g. VLG-CHERRY"
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground"
                    />
                </div>
            )}

            {supportsStock && (
                <div className="space-y-3 rounded-xl border border-border bg-secondary/30 p-3.5">
                    <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-foreground">
                        <span>Track shelf stock</span>
                        <input
                            type="checkbox"
                            checked={trackStock}
                            onChange={(event) =>
                                setTrackStock(event.target.checked)
                            }
                            className="h-4 w-4 rounded border-input accent-foreground"
                        />
                    </label>

                    {trackStock && (
                        <>
                            <div className="grid grid-cols-2 gap-3">
                                {!isEdit && (
                                    <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                            Opening stock
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            step={1}
                                            inputMode="numeric"
                                            value={openingStockQty}
                                            onChange={(event) =>
                                                setOpeningStockQty(
                                                    event.target.value,
                                                )
                                            }
                                            className="money w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground"
                                        />
                                    </div>
                                )}
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                        Low-stock alert at
                                    </label>
                                    <input
                                        type="number"
                                        min={0}
                                        step={1}
                                        inputMode="numeric"
                                        value={lowStockThreshold}
                                        onChange={(event) =>
                                            setLowStockThreshold(
                                                event.target.value,
                                            )
                                        }
                                        placeholder="e.g. 5"
                                        className="money w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground"
                                    />
                                </div>
                            </div>

                            <label className="flex cursor-pointer items-center justify-between text-xs text-foreground">
                                <span>Allow orders when stock hits 0</span>
                                <input
                                    type="checkbox"
                                    checked={allowBackorder}
                                    onChange={(event) =>
                                        setAllowBackorder(event.target.checked)
                                    }
                                    className="h-4 w-4 rounded border-input accent-foreground"
                                />
                            </label>
                        </>
                    )}
                </div>
            )}

            {productType === "PRODUCT" && (
                <div className="space-y-2 border-t border-border pt-3">
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-foreground">
                            Bulk / pack prices
                        </span>
                        <button
                            type="button"
                            onClick={() =>
                                setPriceTiers((previous) => [
                                    ...previous,
                                    {
                                        key: uid(),
                                        minQty: "6",
                                        unitPriceKobo: null,
                                        label: "",
                                    },
                                ])
                            }
                            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-accent-foreground hover:underline"
                        >
                            <Plus className="h-3 w-3" />
                            Add tier
                        </button>
                    </div>

                    {priceTiers.map((tier) => (
                        <div
                            key={tier.key}
                            className="grid grid-cols-12 items-center gap-2"
                        >
                            <input
                                type="number"
                                min={2}
                                step={1}
                                value={tier.minQty}
                                onChange={(event) =>
                                    setPriceTiers((previous) =>
                                        previous.map((item) =>
                                            item.key === tier.key
                                                ? {
                                                    ...item,
                                                    minQty: event.target.value,
                                                }
                                                : item,
                                        ),
                                    )
                                }
                                placeholder="6+"
                                className="money col-span-3 rounded-lg border border-input bg-card px-2 py-1.5 text-xs text-foreground"
                            />
                            <div className="col-span-4">
                                <NairaInput
                                    compact
                                    valueKobo={tier.unitPriceKobo}
                                    onChangeKobo={(value) =>
                                        setPriceTiers((previous) =>
                                            previous.map((item) =>
                                                item.key === tier.key
                                                    ? {
                                                        ...item,
                                                        unitPriceKobo: value,
                                                    }
                                                    : item,
                                            ),
                                        )
                                    }
                                    placeholder="Each"
                                />
                            </div>
                            <input
                                type="text"
                                value={tier.label}
                                onChange={(event) =>
                                    setPriceTiers((previous) =>
                                        previous.map((item) =>
                                            item.key === tier.key
                                                ? {
                                                    ...item,
                                                    label: event.target.value,
                                                }
                                                : item,
                                        ),
                                    )
                                }
                                placeholder="Half dozen"
                                className="col-span-4 rounded-lg border border-input bg-card px-2 py-1.5 text-xs text-foreground"
                            />
                            <button
                                type="button"
                                onClick={() =>
                                    setPriceTiers((previous) =>
                                        previous.filter(
                                            (item) => item.key !== tier.key,
                                        ),
                                    )
                                }
                                aria-label="Remove pack price"
                                className="col-span-1 flex cursor-pointer justify-center text-muted-foreground hover:text-destructive"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {isEdit && (
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border bg-secondary/30 px-3.5 py-2.5 text-xs font-medium text-foreground">
                    <span>Option is active &amp; available to sell</span>
                    <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(event) => setIsActive(event.target.checked)}
                        className="h-4 w-4 rounded border-input accent-foreground"
                    />
                </label>
            )}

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
                    {isPending
                        ? "Saving..."
                        : isEdit
                            ? "Save option"
                            : "Add option"}
                </button>
            </div>
        </form>
    );
}
