"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Plus, Search, Trash2 } from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { NairaInput } from "@/shared/components/naira-input";
import { QuantityInput } from "@/shared/components/quantity-input";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import { editUnfulfilledOrderAction } from "../actions";
import {
    calculateLineTotalKobo,
    calculateOrderTotals,
    FULFILLMENT_MODE_LABELS,
    FULFILLMENT_MODES,
    resolveTieredUnitPriceKobo,
    type FulfillmentMode,
} from "../constants";
import type { OrderFormOptions } from "./new-order-sheet";

type DraftEditItem = {
    key: string;
    variantId: string | null;
    customName: string;
    quantity: number;
    unitPriceKobo: number;
    priceOverridden: boolean;
    discountKobo: number;
};

export type EditableOrderInput = {
    id: string;
    orderCode: string;
    customerName: string;
    fulfillmentMode: FulfillmentMode;
    discountKobo: number;
    taxKobo: number;
    deliveryFeeKobo: number;
    deliveryZoneName: string | null;
    deliveryAddress: string | null;
    amountPaidKobo: number;
    notes: string | null;
    items: ReadonlyArray<{
        variantId: string | null;
        itemNameSnapshot: string;
        variantLabelSnapshot: string | null;
        quantity: number;
        unitPriceKobo: number;
        discountKobo: number;
    }>;
};

type EditOrderSheetProps = {
    open: boolean;
    onClose: () => void;
    order: EditableOrderInput;
    enabledFulfillmentModes: string[];
    options: OrderFormOptions;
    onSuccess?: () => void;
};

function makeKey() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function EditOrderSheet({
    open,
    onClose,
    order,
    enabledFulfillmentModes,
    options,
    onSuccess,
}: EditOrderSheetProps) {
    const enabledModes = useMemo<FulfillmentMode[]>(() => {
        const valid = enabledFulfillmentModes.filter((m): m is FulfillmentMode =>
            (FULFILLMENT_MODES as readonly string[]).includes(m),
        );
        const base: FulfillmentMode[] =
            valid.length > 0 ? valid : ["PAY_RIDER_DIRECTLY", "DYNAMIC_QUOTE", "PICKUP"];
        return base.includes(order.fulfillmentMode)
            ? base
            : [order.fulfillmentMode, ...base];
    }, [enabledFulfillmentModes, order.fulfillmentMode]);

    const variantById = useMemo(
        () => new Map(options.variants.map((v) => [v.variantId, v])),
        [options.variants],
    );

    // Track original quantities reserved by THIS order so we don't block keeping them
    const originalQtyByVariant = useMemo(() => {
        const map = new Map<string, number>();
        for (const item of order.items) {
            if (!item.variantId) continue;
            map.set(item.variantId, (map.get(item.variantId) ?? 0) + item.quantity);
        }
        return map;
    }, [order.items]);

    const [items, setItems] = useState<DraftEditItem[]>([]);
    const [itemSearch, setItemSearch] = useState("");
    const [showCustomItem, setShowCustomItem] = useState(false);
    const [customName, setCustomName] = useState("");
    const [customPriceKobo, setCustomPriceKobo] = useState<number | null>(null);
    const [customQty, setCustomQty] = useState("1");

    const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>(
        order.fulfillmentMode,
    );
    const [deliveryZoneName, setDeliveryZoneName] = useState("");
    const [deliveryFeeKobo, setDeliveryFeeKobo] = useState<number | null>(null);
    const [deliveryAddress, setDeliveryAddress] = useState("");
    const [discountKobo, setDiscountKobo] = useState<number | null>(null);
    const [notes, setNotes] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!open) return;
        setItems(
            order.items.map((item) => ({
                key: makeKey(),
                variantId: item.variantId,
                customName: item.itemNameSnapshot,
                quantity: item.quantity,
                unitPriceKobo: item.unitPriceKobo,
                priceOverridden: false,
                discountKobo: item.discountKobo,
            })),
        );
        setItemSearch("");
        setShowCustomItem(false);
        setCustomName("");
        setCustomPriceKobo(null);
        setCustomQty("1");
        setFulfillmentMode(order.fulfillmentMode);
        setDeliveryZoneName(order.deliveryZoneName ?? "");
        setDeliveryFeeKobo(order.deliveryFeeKobo > 0 ? order.deliveryFeeKobo : null);
        setDeliveryAddress(order.deliveryAddress ?? "");
        setDiscountKobo(order.discountKobo > 0 ? order.discountKobo : null);
        setNotes(order.notes ?? "");
    }, [open, order]);

    const filteredVariants = useMemo(() => {
        const q = itemSearch.trim().toLowerCase();
        const list = q
            ? options.variants.filter(
                (v) =>
                    v.productName.toLowerCase().includes(q) ||
                    v.variantLabel.toLowerCase().includes(q) ||
                    (v.sku && v.sku.toLowerCase().includes(q)),
            )
            : options.variants;
        return list.slice(0, 8);
    }, [itemSearch, options.variants]);

    const lineTotalsKobo = useMemo(
        () =>
            items.map((item) =>
                calculateLineTotalKobo(
                    item.quantity,
                    item.unitPriceKobo,
                    item.discountKobo,
                ),
            ),
        [items],
    );

    const effectiveDeliveryFeeKobo =
        fulfillmentMode === "FIXED_ZONE" || fulfillmentMode === "DYNAMIC_QUOTE"
            ? (deliveryFeeKobo ?? 0)
            : 0;

    const totals = useMemo(
        () =>
            calculateOrderTotals({
                lineTotalsKobo,
                discountKobo: discountKobo ?? 0,
                taxKobo: order.taxKobo,
                deliveryFeeKobo: effectiveDeliveryFeeKobo,
            }),
        [lineTotalsKobo, discountKobo, order.taxKobo, effectiveDeliveryFeeKobo],
    );

    const belowPaidAmount = totals.totalKobo < order.amountPaidKobo;

    function addCatalogVariant(variantId: string) {
        const variant = variantById.get(variantId);
        if (!variant) return;

        setItems((prev) => {
            const existingIndex = prev.findIndex((i) => i.variantId === variantId);
            if (existingIndex >= 0) {
                return prev.map((item, idx) => {
                    if (idx !== existingIndex) return item;
                    const nextQty = item.quantity + 1;
                    const nextPrice = item.priceOverridden
                        ? item.unitPriceKobo
                        : resolveTieredUnitPriceKobo(
                            variant.sellingPriceKobo,
                            nextQty,
                            variant.priceTiers,
                        );
                    return { ...item, quantity: nextQty, unitPriceKobo: nextPrice };
                });
            }

            return [
                ...prev,
                {
                    key: makeKey(),
                    variantId,
                    customName: variant.productName,
                    quantity: 1,
                    unitPriceKobo: resolveTieredUnitPriceKobo(
                        variant.sellingPriceKobo,
                        1,
                        variant.priceTiers,
                    ),
                    priceOverridden: false,
                    discountKobo: 0,
                },
            ];
        });
        setItemSearch("");
    }

    function updateItemQuantity(key: string, nextQty: number) {
        const safeQty = Math.max(1, nextQty);
        setItems((prev) =>
            prev.map((item) => {
                if (item.key !== key) return item;
                if (item.variantId && !item.priceOverridden) {
                    const variant = variantById.get(item.variantId);
                    if (variant) {
                        return {
                            ...item,
                            quantity: safeQty,
                            unitPriceKobo: resolveTieredUnitPriceKobo(
                                variant.sellingPriceKobo,
                                safeQty,
                                variant.priceTiers,
                            ),
                        };
                    }
                }
                return { ...item, quantity: safeQty };
            }),
        );
    }

    function addCustomItem() {
        const trimmed = customName.trim();
        if (!trimmed) {
            toast.error("Enter an item name.");
            return;
        }
        if (customPriceKobo === null || customPriceKobo < 0) {
            toast.error("Enter a price for the custom item.");
            return;
        }
        const qty = Math.max(1, Number(customQty) || 1);
        setItems((prev) => [
            ...prev,
            {
                key: makeKey(),
                variantId: null,
                customName: trimmed,
                quantity: qty,
                unitPriceKobo: customPriceKobo,
                priceOverridden: true,
                discountKobo: 0,
            },
        ]);
        setCustomName("");
        setCustomPriceKobo(null);
        setCustomQty("1");
        setShowCustomItem(false);
    }

    async function handleSubmit() {
        if (isSubmitting) return;
        if (items.length === 0) {
            toast.error("Order must have at least one item.");
            return;
        }
        if (belowPaidAmount) {
            toast.error(
                "Order total cannot be lower than the amount already paid. Issue a refund first.",
            );
            return;
        }

        setIsSubmitting(true);
        const result = await editUnfulfilledOrderAction({
            orderId: order.id,
            items: items.map((item) => ({
                variantId: item.variantId,
                customName: item.variantId ? null : item.customName,
                quantity: item.quantity,
                unitPriceKobo: item.unitPriceKobo,
                discountKobo: item.discountKobo,
            })),
            fulfillmentMode,
            discountKobo: discountKobo ?? 0,
            taxKobo: order.taxKobo,
            deliveryFeeKobo: effectiveDeliveryFeeKobo,
            deliveryZoneName: deliveryZoneName.trim() || null,
            deliveryAddress: deliveryAddress.trim() || null,
            notes: notes.trim() || null,
        });
        setIsSubmitting(false);

        if (!result.ok) {
            toast.error(result.error);
            return;
        }

        toast.success(`Order ${order.orderCode} updated`);
        onSuccess?.();
        onClose();
    }

    return (
        <SlideOverSheet
            open={open}
            onClose={onClose}
            title={`Edit Order · ${order.orderCode}`}
            subtitle={`Customer: ${order.customerName} · Stock reservations adjust automatically`}
            width="xl"
            footer={
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-[11px] text-muted-foreground">Updated total</p>
                        <p className="money text-lg font-semibold text-foreground">
                            {formatNaira(totals.totalKobo)}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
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
                            disabled={isSubmitting || items.length === 0 || belowPaidAmount}
                            className="rounded-lg bg-foreground px-5 py-2 text-sm font-medium text-background hover:opacity-90 disabled:opacity-50"
                        >
                            {isSubmitting ? "Saving..." : "Save Changes"}
                        </button>
                    </div>
                </div>
            }
        >
            <div className="space-y-6">
                {belowPaidAmount && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                        <span>
                            Updated total ({formatNaira(totals.totalKobo)}) is less than the{" "}
                            <strong className="money">{formatNaira(order.amountPaidKobo)}</strong>{" "}
                            already paid. Issue a refund first before reducing the order below
                            what was paid.
                        </span>
                    </div>
                )}

                {/* Items */}
                <section className="space-y-3">
                    <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Items
                        </h3>
                        <button
                            type="button"
                            onClick={() => setShowCustomItem((v) => !v)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Custom item
                        </button>
                    </div>

                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <input
                            type="text"
                            value={itemSearch}
                            onChange={(e) => setItemSearch(e.target.value)}
                            placeholder="Search products to add..."
                            className="w-full rounded-lg border border-input bg-card py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                        />
                    </div>

                    {filteredVariants.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {filteredVariants.map((v) => {
                                const effectiveAvailable =
                                    v.availableQuantity + (originalQtyByVariant.get(v.variantId) ?? 0);
                                const outOfStock =
                                    v.trackStock && !v.allowBackorder && effectiveAvailable <= 0;
                                return (
                                    <button
                                        key={v.variantId}
                                        type="button"
                                        disabled={outOfStock}
                                        onClick={() => addCatalogVariant(v.variantId)}
                                        className={cn(
                                            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                                            outOfStock
                                                ? "cursor-not-allowed border-border bg-muted/40 text-muted-foreground opacity-60"
                                                : "border-border bg-card text-foreground hover:bg-secondary",
                                        )}
                                    >
                                        <Plus className="h-3 w-3 text-muted-foreground" />
                                        <span className="font-medium">
                                            {v.productName}
                                            {v.variantLabel && v.variantLabel !== "Default"
                                                ? ` (${v.variantLabel})`
                                                : ""}
                                        </span>
                                        <span className="money text-muted-foreground">
                                            {formatNaira(v.sellingPriceKobo)}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {showCustomItem && (
                        <div className="grid grid-cols-1 gap-2 rounded-xl border border-dashed border-border bg-muted/30 p-3 sm:grid-cols-12">
                            <input
                                type="text"
                                value={customName}
                                onChange={(e) => setCustomName(e.target.value)}
                                placeholder="Item or service name"
                                className="rounded-lg border border-input bg-card px-3 py-1.5 text-xs sm:col-span-5"
                            />
                            <div className="sm:col-span-4">
                                <NairaInput
                                    compact
                                    valueKobo={customPriceKobo}
                                    onChangeKobo={setCustomPriceKobo}
                                    placeholder="Unit price"
                                />
                            </div>
                            <QuantityInput
                                value={customQty}
                                onChange={setCustomQty}
                                min={1}
                                placeholder="Qty"
                                className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs sm:col-span-1"
                            />
                            <button
                                type="button"
                                onClick={addCustomItem}
                                className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background sm:col-span-2"
                            >
                                Add
                            </button>
                        </div>
                    )}

                    {items.length > 0 && (
                        <div className="divide-y divide-border rounded-xl border border-border bg-card">
                            {items.map((item) => {
                                const variant = item.variantId
                                    ? variantById.get(item.variantId)
                                    : null;
                                const lineTotal = calculateLineTotalKobo(
                                    item.quantity,
                                    item.unitPriceKobo,
                                    item.discountKobo,
                                );
                                return (
                                    <div
                                        key={item.key}
                                        className="flex flex-wrap items-center justify-between gap-2 p-3"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-medium text-foreground">
                                                {variant ? variant.productName : item.customName}
                                                {variant && variant.variantLabel !== "Default" && (
                                                    <span className="text-muted-foreground">
                                                        {" "}
                                                        · {variant.variantLabel}
                                                    </span>
                                                )}
                                            </p>
                                            <p className="money text-xs text-muted-foreground">
                                                {formatNaira(item.unitPriceKobo)} each
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <div className="flex items-center rounded-lg border border-input bg-background">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateItemQuantity(item.key, item.quantity - 1)
                                                    }
                                                    className="px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground"
                                                >
                                                    −
                                                </button>
                                                <QuantityInput
                                                    value={String(item.quantity)}
                                                    onChange={(val) =>
                                                        updateItemQuantity(
                                                            item.key,
                                                            Math.max(1, Number(val) || 1),
                                                        )
                                                    }
                                                    min={1}
                                                    className="w-10 bg-transparent text-center text-xs font-medium text-foreground focus:outline-none"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateItemQuantity(item.key, item.quantity + 1)
                                                    }
                                                    className="px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground"
                                                >
                                                    +
                                                </button>
                                            </div>

                                            <span className="money w-20 text-right text-sm font-semibold text-foreground">
                                                {formatNaira(lineTotal)}
                                            </span>

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setItems((prev) =>
                                                        prev.filter((i) => i.key !== item.key),
                                                    )
                                                }
                                                aria-label="Remove item"
                                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-destructive"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* Delivery */}
                <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Delivery
                    </h3>

                    <div className="flex flex-wrap gap-1.5">
                        {enabledModes.map((mode) => (
                            <button
                                key={mode}
                                type="button"
                                onClick={() => {
                                    setFulfillmentMode(mode);
                                    if (mode !== "FIXED_ZONE" && mode !== "DYNAMIC_QUOTE") {
                                        setDeliveryFeeKobo(null);
                                    }
                                }}
                                className={cn(
                                    "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                                    fulfillmentMode === mode
                                        ? "border-foreground bg-foreground text-background"
                                        : "border-border bg-card text-foreground hover:bg-secondary",
                                )}
                            >
                                {FULFILLMENT_MODE_LABELS[mode]}
                            </button>
                        ))}
                    </div>

                    {fulfillmentMode === "FIXED_ZONE" && options.deliveryZones.length > 0 && (
                        <select
                            value={deliveryZoneName}
                            onChange={(e) => {
                                const zoneName = e.target.value;
                                setDeliveryZoneName(zoneName);
                                const zone = options.deliveryZones.find((z) => z.name === zoneName);
                                if (zone?.feeKobo != null) setDeliveryFeeKobo(zone.feeKobo);
                            }}
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        >
                            <option value="">Select delivery zone...</option>
                            {options.deliveryZones.map((z) => (
                                <option key={z.id} value={z.name}>
                                    {z.name}
                                    {z.feeKobo != null ? ` — ${formatNaira(z.feeKobo)}` : ""}
                                </option>
                            ))}
                        </select>
                    )}

                    {(fulfillmentMode === "FIXED_ZONE" ||
                        fulfillmentMode === "DYNAMIC_QUOTE") && (
                            <div className="space-y-1">
                                <label className="text-xs text-muted-foreground">
                                    Delivery fee collected by you
                                </label>
                                <NairaInput
                                    valueKobo={deliveryFeeKobo}
                                    onChangeKobo={setDeliveryFeeKobo}
                                    placeholder="0"
                                />
                            </div>
                        )}

                    {fulfillmentMode !== "PICKUP" &&
                        fulfillmentMode !== "DIGITAL_OR_SERVICE" && (
                            <input
                                type="text"
                                value={deliveryAddress}
                                onChange={(e) => setDeliveryAddress(e.target.value)}
                                placeholder="Delivery address"
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        )}
                </section>

                {/* Discount & Notes */}
                <section className="space-y-3">
                    <div>
                        <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Order discount
                        </label>
                        <NairaInput
                            valueKobo={discountKobo}
                            onChangeKobo={setDiscountKobo}
                            placeholder="0"
                        />
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Notes
                        </label>
                        <textarea
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Delivery or packing notes..."
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                    </div>
                </section>
            </div>
        </SlideOverSheet>
    );
}