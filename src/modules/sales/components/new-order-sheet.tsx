"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Copy,
    MessageCircle,
    Plus,
    Search,
    Sparkles,
    Trash2,
    Truck,
    UserPlus,
    X,
} from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { NairaInput } from "@/shared/components/naira-input";
import { QuantityInput } from "@/shared/components/quantity-input";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import { createOrderAction, parseWhatsAppOrderAction } from "../actions";
import {
    calculateLineTotalKobo,
    calculateOrderTotals,
    derivePaymentStatus,
    FULFILLMENT_MODE_LABELS,
    FULFILLMENT_MODES,
    PAYMENT_METHOD_LABELS,
    PAYMENT_METHODS,
    resolveTieredUnitPriceKobo,
    type CaptureMethod,
    type FulfillmentMode,
    type PaymentMethod,
} from "../constants";
import {
    buildRiderDispatchMessage,
    buildWhatsAppReceiptMessage,
    buildWhatsAppUrl,
} from "../lib/whatsapp-messages";
import type { getOrderFormOptions } from "../queries";

export type OrderFormOptions = Awaited<ReturnType<typeof getOrderFormOptions>>;

type DraftLineItem = {
    key: string;
    variantId: string | null;
    customName: string;
    quantity: number;
    unitPriceKobo: number;
    priceOverridden: boolean;
    discountKobo: number;
};

type PaymentModeOption = "PAID" | "PART_PAID" | "UNPAID";

type SavedOrderReward = {
    id: string;
    orderCode: string;
    customerName: string;
    customerPhone: string | null;
    receiptMessage: string;
    riderMessage: string | null;
};

type NewOrderSheetProps = {
    open: boolean;
    onClose: () => void;
    vendor: {
        id: string;
        businessName: string;
        businessAddress: string | null;
        receiptFooterNote: string | null;
        fulfillmentModes: string[];
    };
    options: OrderFormOptions;
    onOrderCreated?: (order: { id: string; orderCode: string }) => void;
};

function makeKey() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function removePersistedAiText(storageKey: string) {
    try {
        const raw = sessionStorage.getItem(storageKey);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved && typeof saved === "object" && "aiText" in saved) {
            delete saved.aiText;
            sessionStorage.setItem(storageKey, JSON.stringify(saved));
        }
    } catch {
        // Ignore corrupted or unavailable session storage.
    }
}

export function NewOrderSheet({
    open,
    onClose,
    vendor,
    options,
    onOrderCreated,
}: NewOrderSheetProps) {
    const storageKey = `vd_new_order_draft_${vendor.id}`;

    const enabledModes = useMemo<FulfillmentMode[]>(() => {
        const valid = vendor.fulfillmentModes.filter((m): m is FulfillmentMode =>
            (FULFILLMENT_MODES as readonly string[]).includes(m),
        );
        return valid.length > 0 ? valid : ["PAY_RIDER_DIRECTLY", "DYNAMIC_QUOTE", "PICKUP"];
    }, [vendor.fulfillmentModes]);

    const defaultAccountId = options.accounts[0]?.id ?? "";

    // AI Paste state
    const [aiOpen, setAiOpen] = useState(true);
    const [aiText, setAiText] = useState("");
    const [aiLoading, setAiLoading] = useState(false);
    const [aiWarnings, setAiWarnings] = useState<string[]>([]);
    const [captureMethod, setCaptureMethod] = useState<CaptureMethod>("MANUAL");

    // Items state
    const [items, setItems] = useState<DraftLineItem[]>([]);
    const [itemSearch, setItemSearch] = useState("");
    const [showCustomItem, setShowCustomItem] = useState(false);
    const [customName, setCustomName] = useState("");
    const [customPriceKobo, setCustomPriceKobo] = useState<number | null>(null);
    const [customQty, setCustomQty] = useState("1");

    // Customer state
    const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
    const [customerName, setCustomerName] = useState("");
    const [customerPhone, setCustomerPhone] = useState("");
    const [customerIg, setCustomerIg] = useState("");
    const [showExtraCustomer, setShowExtraCustomer] = useState(false);
    const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

    // Delivery state
    const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>(
        enabledModes[0] ?? "PAY_RIDER_DIRECTLY",
    );
    const [deliveryZoneName, setDeliveryZoneName] = useState("");
    const [deliveryFeeKobo, setDeliveryFeeKobo] = useState<number | null>(null);
    const [deliveryAddress, setDeliveryAddress] = useState("");

    // Payment state
    const [paymentMode, setPaymentMode] = useState<PaymentModeOption>("PAID");
    const [amountPaidKobo, setAmountPaidKobo] = useState<number | null>(null);
    const [accountId, setAccountId] = useState(defaultAccountId);
    const [paymentMethod, setPaymentMethod] =
        useState<PaymentMethod>("BANK_TRANSFER");
    const [paymentDueDate, setPaymentDueDate] = useState("");

    // More options (collapsed by default)
    const [moreOpen, setMoreOpen] = useState(false);
    const [discountId, setDiscountId] = useState("");
    const [manualDiscountKobo, setManualDiscountKobo] = useState<number | null>(null);
    const [salesChannelId, setSalesChannelId] = useState("");
    const [alreadyDelivered, setAlreadyDelivered] = useState(false);
    const [orderedAt, setOrderedAt] = useState("");
    const [notes, setNotes] = useState("");

    // Submission & reward state
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [savedReward, setSavedReward] = useState<SavedOrderReward | null>(null);
    const [copiedRider, setCopiedRider] = useState(false);

    const variantById = useMemo(
        () => new Map(options.variants.map((v) => [v.variantId, v])),
        [options.variants],
    );

    // Restore order details on open; pasted chat text is intentionally temporary.
    // This effect intentionally hydrates form state from sessionStorage.
    /* eslint-disable react-hooks/set-state-in-effect */
    useEffect(() => {
        if (!open) return;
        removePersistedAiText(storageKey);
        try {
            const raw = sessionStorage.getItem(storageKey);
            if (!raw) return;
            const saved = JSON.parse(raw);
            if (Array.isArray(saved.items) && saved.items.length > 0) {
                setItems(saved.items);
            }
            if (typeof saved.customerName === "string") setCustomerName(saved.customerName);
            if (typeof saved.customerPhone === "string") setCustomerPhone(saved.customerPhone);
            if (typeof saved.deliveryAddress === "string") {
                setDeliveryAddress(saved.deliveryAddress);
            }
        } catch {
            // ignore corrupted storage
        }
    }, [open, storageKey]);
    /* eslint-enable react-hooks/set-state-in-effect */

    // Persist lightweight draft automatically
    useEffect(() => {
        if (!open || savedReward) return;
        try {
            sessionStorage.setItem(
                storageKey,
                JSON.stringify({
                    items,
                    customerName,
                    customerPhone,
                    deliveryAddress,
                }),
            );
        } catch {
            // ignore quota errors
        }
    }, [open, savedReward, storageKey, items, customerName, customerPhone, deliveryAddress]);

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

    const matchingCustomers = useMemo(() => {
        const q = customerName.trim().toLowerCase();
        if (!q || selectedCustomerId) return [];
        return options.customers
            .filter(
                (c) =>
                    c.name.toLowerCase().includes(q) ||
                    (c.phone && c.phone.includes(q)) ||
                    (c.instagramHandle && c.instagramHandle.toLowerCase().includes(q)),
            )
            .slice(0, 5);
    }, [customerName, selectedCustomerId, options.customers]);

    // Live totals math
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

    const subtotalKobo = useMemo(
        () => lineTotalsKobo.reduce((sum, n) => sum + n, 0),
        [lineTotalsKobo],
    );

    const activePromo = useMemo(
        () => options.discounts.find((d) => d.id === discountId) ?? null,
        [discountId, options.discounts],
    );

    const effectiveDiscountKobo = useMemo(() => {
        if (activePromo) {
            if (subtotalKobo < activePromo.minOrderKobo) return 0;
            return activePromo.type === "PERCENTAGE"
                ? Math.min(subtotalKobo, Math.round((subtotalKobo * activePromo.value) / 100))
                : Math.min(subtotalKobo, activePromo.value);
        }
        return Math.min(subtotalKobo, manualDiscountKobo ?? 0);
    }, [activePromo, subtotalKobo, manualDiscountKobo]);

    const effectiveDeliveryFeeKobo =
        fulfillmentMode === "FIXED_ZONE" || fulfillmentMode === "DYNAMIC_QUOTE"
            ? (deliveryFeeKobo ?? 0)
            : 0;

    const totals = useMemo(
        () =>
            calculateOrderTotals({
                lineTotalsKobo,
                discountKobo: effectiveDiscountKobo,
                taxKobo: 0,
                deliveryFeeKobo: effectiveDeliveryFeeKobo,
            }),
        [lineTotalsKobo, effectiveDiscountKobo, effectiveDeliveryFeeKobo],
    );

    function resetForm() {
        setAiText("");
        setAiWarnings([]);
        setCaptureMethod("MANUAL");
        setItems([]);
        setItemSearch("");
        setShowCustomItem(false);
        setCustomName("");
        setCustomPriceKobo(null);
        setCustomQty("1");
        setSelectedCustomerId(null);
        setCustomerName("");
        setCustomerPhone("");
        setCustomerIg("");
        setShowExtraCustomer(false);
        setFulfillmentMode(enabledModes[0] ?? "PAY_RIDER_DIRECTLY");
        setDeliveryZoneName("");
        setDeliveryFeeKobo(null);
        setDeliveryAddress("");
        setPaymentMode("PAID");
        setAmountPaidKobo(null);
        setAccountId(defaultAccountId);
        setPaymentMethod("BANK_TRANSFER");
        setPaymentDueDate("");
        setMoreOpen(false);
        setDiscountId("");
        setManualDiscountKobo(null);
        setSalesChannelId("");
        setAlreadyDelivered(false);
        setOrderedAt("");
        setNotes("");
        setSavedReward(null);
        setCopiedRider(false);
        try {
            sessionStorage.removeItem(storageKey);
        } catch {
            // ignore
        }
    }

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

    async function handleAiParse() {
        if (aiText.trim().length < 3) {
            toast.error("Paste a WhatsApp or DM message first.");
            return;
        }
        setAiLoading(true);
        setAiWarnings([]);

        const result = await parseWhatsAppOrderAction(aiText);
        setAiLoading(false);

        if (!result.ok) {
            toast.error(result.error);
            return;
        }

        const draft = result.data;
        setCaptureMethod("AI_PASTE");
        setAiWarnings(draft.warnings);

        // Match existing customer by phone or IG handle if present
        const matchedCust = options.customers.find(
            (c) =>
                (draft.customer.phone && c.phone === draft.customer.phone) ||
                (draft.customer.instagramHandle &&
                    c.instagramHandle === draft.customer.instagramHandle),
        );

        if (matchedCust) {
            setSelectedCustomerId(matchedCust.id);
            setCustomerName(matchedCust.name);
            setCustomerPhone(matchedCust.phone ?? draft.customer.phone ?? "");
            setCustomerIg(
                matchedCust.instagramHandle ?? draft.customer.instagramHandle ?? "",
            );
        } else {
            setSelectedCustomerId(null);
            setCustomerName(draft.customer.name);
            setCustomerPhone(draft.customer.phone ?? "");
            setCustomerIg(draft.customer.instagramHandle ?? "");
            if (draft.customer.phone || draft.customer.instagramHandle) {
                setShowExtraCustomer(true);
            }
        }

        if (draft.customer.deliveryAddress) {
            setDeliveryAddress(draft.customer.deliveryAddress);
        } else if (matchedCust?.defaultAddress) {
            setDeliveryAddress(matchedCust.defaultAddress);
        }

        // Hydrate items
        const nextItems: DraftLineItem[] = draft.items.map((item) => {
            if (item.variantId) {
                const variant = variantById.get(item.variantId);
                if (variant) {
                    const tiered = resolveTieredUnitPriceKobo(
                        variant.sellingPriceKobo,
                        item.quantity,
                        variant.priceTiers,
                    );
                    return {
                        key: makeKey(),
                        variantId: variant.variantId,
                        customName: variant.productName,
                        quantity: item.quantity,
                        unitPriceKobo: item.unitPriceKobo ?? tiered,
                        priceOverridden: item.unitPriceKobo !== undefined,
                        discountKobo: 0,
                    };
                }
            }
            return {
                key: makeKey(),
                variantId: null,
                customName: item.customName || "Custom item",
                quantity: item.quantity,
                unitPriceKobo: item.unitPriceKobo ?? 0,
                priceOverridden: true,
                discountKobo: 0,
            };
        });
        if (nextItems.length > 0) setItems(nextItems);

        setFulfillmentMode(draft.fulfillmentMode);
        if (draft.deliveryZoneName) setDeliveryZoneName(draft.deliveryZoneName);
        if (draft.deliveryFeeKobo > 0) setDeliveryFeeKobo(draft.deliveryFeeKobo);

        setPaymentMode(draft.paymentMode);
        setPaymentMethod(draft.paymentMethod);
        if (draft.paymentMode === "PART_PAID" && draft.amountPaidKobo > 0) {
            setAmountPaidKobo(draft.amountPaidKobo);
        }
        if (draft.paymentDueDate) setPaymentDueDate(draft.paymentDueDate);
        if (draft.notes) {
            setNotes(draft.notes);
            setMoreOpen(true);
        }

        toast.success("Chat auto-filled — review and create the order.");
    }

    async function handleSubmit() {
        if (isSubmitting) return;
        if (items.length === 0) {
            toast.error("Add at least one item to the order.");
            return;
        }
        if (!selectedCustomerId && !customerName.trim()) {
            toast.error("Enter the customer's name.");
            return;
        }

        const paidNowKobo =
            paymentMode === "PAID"
                ? totals.totalKobo
                : paymentMode === "PART_PAID"
                    ? (amountPaidKobo ?? 0)
                    : 0;

        if (paymentMode === "PART_PAID" && paidNowKobo <= 0) {
            toast.error("Enter how much the customer paid now.");
            return;
        }
        if (paidNowKobo > totals.totalKobo) {
            toast.error("Amount paid cannot exceed the order total.");
            return;
        }
        if (paidNowKobo > 0 && !accountId) {
            toast.error("Select which account received the payment.");
            return;
        }

        setIsSubmitting(true);
        const payload = {
            ...(selectedCustomerId
                ? { customerId: selectedCustomerId }
                : {
                    customer: {
                        name: customerName.trim(),
                        phone: customerPhone.trim() || null,
                        instagramHandle: customerIg.trim() || null,
                        defaultAddress: deliveryAddress.trim() || null,
                    },
                }),
            salesChannelId: salesChannelId || null,
            captureMethod,
            fulfillmentMode,
            fulfillmentStatus: alreadyDelivered ? "COMPLETED" : "UNFULFILLED",
            items: items.map((item) => ({
                variantId: item.variantId,
                customName: item.variantId ? null : item.customName,
                quantity: item.quantity,
                unitPriceKobo: item.unitPriceKobo,
                discountKobo: item.discountKobo,
            })),
            discountId: discountId || null,
            discountKobo: discountId ? 0 : effectiveDiscountKobo,
            taxKobo: 0,
            deliveryFeeKobo: effectiveDeliveryFeeKobo,
            deliveryZoneName: deliveryZoneName.trim() || null,
            deliveryAddress: deliveryAddress.trim() || null,
            notes: notes.trim() || null,
            orderedAt: orderedAt ? new Date(`${orderedAt}T12:00:00+01:00`) : undefined,
            paymentDueDate: paymentDueDate
                ? new Date(`${paymentDueDate}T18:00:00+01:00`)
                : null,
            payments:
                paidNowKobo > 0
                    ? [
                        {
                            accountId,
                            amountKobo: paidNowKobo,
                            paymentMethod,
                        },
                    ]
                    : [],
        };

        const result = await createOrderAction(payload);
        setIsSubmitting(false);

        if (!result.ok) {
            toast.error(result.error);
            return;
        }

        const receiptItems = items.map((item) => {
            const variant = item.variantId ? variantById.get(item.variantId) : null;
            return {
                itemNameSnapshot: variant ? variant.productName : item.customName,
                variantLabelSnapshot: variant ? variant.variantLabel : null,
                quantity: item.quantity,
                lineTotalKobo: calculateLineTotalKobo(
                    item.quantity,
                    item.unitPriceKobo,
                    item.discountKobo,
                ),
            };
        });

        const resolvedName = customerName.trim() || "Customer";
        const resolvedPhone = customerPhone.trim() || null;

        const receiptMessage = buildWhatsAppReceiptMessage({
            businessName: vendor.businessName,
            orderCode: result.data.orderCode,
            customerName: resolvedName,
            orderedAt: orderedAt ? new Date(`${orderedAt}T12:00:00+01:00`) : new Date(),
            items: receiptItems,
            subtotalKobo: totals.subtotalKobo,
            discountKobo: totals.discountKobo,
            deliveryFeeKobo: totals.deliveryFeeKobo,
            totalKobo: totals.totalKobo,
            amountPaidKobo: paidNowKobo,
            paymentStatus: derivePaymentStatus(totals.totalKobo, paidNowKobo),
            fulfillmentMode,
            receiptFooterNote: vendor.receiptFooterNote,
        });

        const isPhysicalDelivery =
            fulfillmentMode === "FIXED_ZONE" ||
            fulfillmentMode === "PAY_RIDER_DIRECTLY" ||
            fulfillmentMode === "DYNAMIC_QUOTE";

        const riderMessage = isPhysicalDelivery
            ? buildRiderDispatchMessage({
                orderCode: result.data.orderCode,
                vendorName: vendor.businessName,
                pickupAddress: vendor.businessAddress,
                customerName: resolvedName,
                customerPhone: resolvedPhone,
                deliveryAddress: deliveryAddress.trim() || null,
                deliveryZoneName: deliveryZoneName.trim() || null,
                fulfillmentMode,
                items: receiptItems,
            })
            : null;

        try {
            sessionStorage.removeItem(storageKey);
        } catch {
            // ignore
        }

        setSavedReward({
            id: result.data.id,
            orderCode: result.data.orderCode,
            customerName: resolvedName,
            customerPhone: resolvedPhone,
            receiptMessage,
            riderMessage,
        });

        toast.success(`Order ${result.data.orderCode} saved!`);
        onOrderCreated?.(result.data);
    }
    function handleClose() {
        setAiText("");
        removePersistedAiText(storageKey);
        if (savedReward) resetForm();
        onClose();
    }

    return (
        <SlideOverSheet
            open={open}
            onClose={handleClose}
            title={savedReward ? `Order ${savedReward.orderCode} Saved` : "New Order"}
            subtitle={
                savedReward
                    ? "Send the receipt or dispatch details in one tap"
                    : "Paste a WhatsApp chat to auto-fill, or log quickly below"
            }
            width="xl"
            mobileFullScreen
            footer={
                savedReward ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={resetForm}
                            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
                        >
                            Log another order
                        </button>
                        <Link
                            href={`/orders/${savedReward.id}`}
                            onClick={handleClose}
                            className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90"
                        >
                            View order details
                        </Link>
                    </div>
                ) : (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center justify-between gap-4 sm:justify-start">
                            <div>
                                <p className="text-[11px] text-muted-foreground">
                                    Order total
                                </p>
                                <p className="money text-lg font-semibold text-foreground">
                                    {formatNaira(totals.totalKobo)}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={handleClose}
                                disabled={isSubmitting}
                                className="rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-50 sm:hidden"
                            >
                                Cancel
                            </button>
                        </div>
                        <div className="flex items-center gap-2 sm:ml-auto">
                            <button
                                type="button"
                                onClick={handleClose}
                                disabled={isSubmitting}
                                className="hidden rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-50 sm:inline-flex"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleSubmit}
                                disabled={isSubmitting || items.length === 0}
                                className="min-h-12 w-full rounded-lg bg-foreground px-5 py-3 text-sm font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50 sm:w-auto"
                            >
                                {isSubmitting ? "Creating order..." : "Create order"}
                            </button>
                        </div>
                    </div>
                )
            }
        >
            {savedReward ? (
                <div className="space-y-4 py-2">
                    <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-950">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                        <div>
                            <p className="text-sm font-semibold">
                                {savedReward.orderCode} recorded for {savedReward.customerName}
                            </p>
                            <p className="mt-0.5 text-xs text-emerald-800">
                                Stock and payment ledger have been updated automatically.
                            </p>
                        </div>
                    </div>

                    <div className="grid gap-2.5">
                        <a
                            href={buildWhatsAppUrl(
                                savedReward.customerPhone,
                                savedReward.receiptMessage,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                        >
                            <MessageCircle className="h-4 w-4" />
                            Send Receipt on WhatsApp
                        </a>

                        {savedReward.riderMessage && (
                            <button
                                type="button"
                                onClick={async () => {
                                    await navigator.clipboard.writeText(savedReward.riderMessage!);
                                    setCopiedRider(true);
                                    toast.success("Copied dispatch details for rider!");
                                    setTimeout(() => setCopiedRider(false), 2500);
                                }}
                                className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
                            >
                                {copiedRider ? (
                                    <Check className="h-4 w-4 text-emerald-600" />
                                ) : (
                                    <Truck className="h-4 w-4" />
                                )}
                                {copiedRider ? "Copied for Rider" : "Copy for Dispatch Rider"}
                            </button>
                        )}
                    </div>

                    <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                        <div className="mb-2 flex items-center justify-between">
                            <p className="text-xs font-medium text-muted-foreground">
                                Receipt preview
                            </p>
                            <button
                                type="button"
                                onClick={async () => {
                                    await navigator.clipboard.writeText(savedReward.receiptMessage);
                                    toast.success("Receipt text copied");
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                            >
                                <Copy className="h-3.5 w-3.5" />
                                Copy text
                            </button>
                        </div>
                        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                            {savedReward.receiptMessage}
                        </pre>
                    </div>
                </div>
            ) : (
                <div className="space-y-6">
                    {/* 0. AI WhatsApp Paste Bar */}
                    <div className="rounded-xl border border-border bg-secondary/40 p-3.5">
                        <button
                            type="button"
                            onClick={() => setAiOpen((v) => !v)}
                            className="flex w-full items-center justify-between text-left"
                        >
                            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                <Sparkles className="h-4 w-4 text-amber-600" />
                                Paste WhatsApp / DM Order
                            </span>
                            {aiOpen ? (
                                <ChevronUp className="h-4 w-4 text-muted-foreground" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-muted-foreground" />
                            )}
                        </button>

                        {aiOpen && (
                            <div className="mt-2.5 space-y-2">
                                <textarea
                                    rows={3}
                                    value={aiText}
                                    onChange={(e) => setAiText(e.target.value)}
                                    placeholder='e.g. "2 berry gloss & 1 clear, send to 14 Admiralty way Lekki ph1. Tola 08031234567. I just sent 10k, balance Friday"'
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                                />
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-[11px] text-muted-foreground">
                                        Understands English, SMS shorthand & Pidgin. Always review before saving.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleAiParse}
                                        disabled={aiLoading || aiText.trim().length < 3}
                                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                                    >
                                        <Sparkles className="h-3.5 w-3.5" />
                                        {aiLoading ? "Reading chat..." : "Auto-fill"}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    {aiWarnings.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
                            <p className="mb-1 flex items-center gap-1.5 font-semibold">
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                                Double-check these details:
                            </p>
                            <ul className="list-disc space-y-0.5 pl-4">
                                {aiWarnings.map((w) => (
                                    <li key={w}>{w}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* 1. Items */}
                    <section className="space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                1. What did they buy?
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
                                placeholder="Search your products to add..."
                                className="w-full rounded-lg border border-input bg-card py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                            />
                        </div>

                        {filteredVariants.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {filteredVariants.map((v) => {
                                    const outOfStock =
                                        v.trackStock && !v.allowBackorder && v.availableQuantity <= 0;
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
                                            {v.trackStock && (
                                                <span
                                                    className={cn(
                                                        "rounded px-1 text-[10px]",
                                                        outOfStock
                                                            ? "bg-rose-100 text-rose-700"
                                                            : "bg-secondary text-muted-foreground",
                                                    )}
                                                >
                                                    {outOfStock ? "Out" : `${v.availableQuantity} left`}
                                                </span>
                                            )}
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
                                    const tierApplied =
                                        variant &&
                                        !item.priceOverridden &&
                                        item.unitPriceKobo < variant.sellingPriceKobo;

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
                                                <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                                                    <span className="money">
                                                        {formatNaira(item.unitPriceKobo)} each
                                                    </span>
                                                    {tierApplied && (
                                                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                                            Bulk price
                                                        </span>
                                                    )}
                                                    {!item.variantId && (
                                                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px]">
                                                            Custom
                                                        </span>
                                                    )}
                                                </div>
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

                    {/* 2. Customer */}
                    <section className="space-y-2.5">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                2. Customer
                            </h3>
                            <button
                                type="button"
                                onClick={() => setShowExtraCustomer((v) => !v)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                                <UserPlus className="h-3.5 w-3.5" />
                                {showExtraCustomer ? "Hide phone / IG" : "+ Phone / IG"}
                            </button>
                        </div>

                        <div className="relative">
                            <input
                                type="text"
                                value={customerName}
                                onFocus={() => setShowCustomerDropdown(true)}
                                onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 150)}
                                onChange={(e) => {
                                    setCustomerName(e.target.value);
                                    setSelectedCustomerId(null);
                                    setShowCustomerDropdown(true);
                                }}
                                placeholder="Type customer name or search existing..."
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                            />
                            {selectedCustomerId && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedCustomerId(null);
                                        setCustomerName("");
                                        setCustomerPhone("");
                                        setCustomerIg("");
                                    }}
                                    className="absolute right-2.5 top-2 rounded p-0.5 text-muted-foreground hover:bg-secondary"
                                    aria-label="Clear selected customer"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}

                            {showCustomerDropdown && matchingCustomers.length > 0 && (
                                <div className="absolute z-20 mt-1 w-full rounded-xl border border-border bg-card p-1 shadow-lg">
                                    {matchingCustomers.map((c) => (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => {
                                                setSelectedCustomerId(c.id);
                                                setCustomerName(c.name);
                                                setCustomerPhone(c.phone ?? "");
                                                setCustomerIg(c.instagramHandle ?? "");
                                                if (c.defaultAddress && !deliveryAddress) {
                                                    setDeliveryAddress(c.defaultAddress);
                                                }
                                                setShowCustomerDropdown(false);
                                            }}
                                            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs hover:bg-secondary"
                                        >
                                            <span className="font-medium text-foreground">{c.name}</span>
                                            <span className="text-muted-foreground">
                                                {c.phone || (c.instagramHandle ? `@${c.instagramHandle}` : "")}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {showExtraCustomer && (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <input
                                    type="tel"
                                    value={customerPhone}
                                    onChange={(e) => setCustomerPhone(e.target.value)}
                                    placeholder="WhatsApp / Phone (optional)"
                                    className="rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                />
                                <input
                                    type="text"
                                    value={customerIg}
                                    onChange={(e) => setCustomerIg(e.target.value)}
                                    placeholder="Instagram handle (optional)"
                                    className="rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                />
                            </div>
                        )}
                    </section>

                    {/* 3. Delivery */}
                    <section className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            3. Delivery
                        </h3>

                        <div className="flex flex-wrap gap-1.5">
                            {enabledModes.map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => {
                                        setFulfillmentMode(mode);
                                        if (
                                            mode !== "FIXED_ZONE" &&
                                            mode !== "DYNAMIC_QUOTE"
                                        ) {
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
                                        Delivery fee you are collecting (leave 0 if quoting later)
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
                                    placeholder="Delivery address (optional)"
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                />
                            )}
                    </section>

                    {/* 4. Payment */}
                    <section className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            4. Payment
                        </h3>

                        <div className="grid grid-cols-3 gap-2">
                            {(
                                [
                                    { value: "PAID", label: "Paid in full" },
                                    { value: "PART_PAID", label: "Part-paid" },
                                    { value: "UNPAID", label: "Pay later" },
                                ] as const
                            ).map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => setPaymentMode(opt.value)}
                                    className={cn(
                                        "rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                                        paymentMode === opt.value
                                            ? "border-foreground bg-foreground text-background"
                                            : "border-border bg-card text-foreground hover:bg-secondary",
                                    )}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>

                        {paymentMode === "PART_PAID" && (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs text-muted-foreground">
                                        Amount paid now
                                    </label>
                                    <NairaInput
                                        valueKobo={amountPaidKobo}
                                        onChangeKobo={setAmountPaidKobo}
                                        placeholder="0"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs text-muted-foreground">
                                        Balance due date (optional)
                                    </label>
                                    <input
                                        type="date"
                                        value={paymentDueDate}
                                        onChange={(e) => setPaymentDueDate(e.target.value)}
                                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                    />
                                </div>
                            </div>
                        )}

                        {paymentMode !== "UNPAID" && (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <select
                                    value={accountId}
                                    onChange={(e) => setAccountId(e.target.value)}
                                    className="rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                >
                                    {options.accounts.map((acc) => (
                                        <option key={acc.id} value={acc.id}>
                                            {acc.name}
                                            {acc.isDefaultCheckout ? " (Default)" : ""}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    value={paymentMethod}
                                    onChange={(e) =>
                                        setPaymentMethod(e.target.value as PaymentMethod)
                                    }
                                    className="rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                >
                                    {PAYMENT_METHODS.map((m) => (
                                        <option key={m} value={m}>
                                            {PAYMENT_METHOD_LABELS[m]}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </section>

                    {/* More Options (collapsed by default) */}
                    <div className="rounded-xl border border-border">
                        <button
                            type="button"
                            onClick={() => setMoreOpen((v) => !v)}
                            className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                            <span>More options (discount, channel, date, notes)</span>
                            {moreOpen ? (
                                <ChevronUp className="h-4 w-4" />
                            ) : (
                                <ChevronDown className="h-4 w-4" />
                            )}
                        </button>

                        {moreOpen && (
                            <div className="space-y-3 border-t border-border p-3.5">
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <div>
                                        <label className="mb-1 block text-xs text-muted-foreground">
                                            Order discount (optional)
                                        </label>
                                        <NairaInput
                                            valueKobo={manualDiscountKobo}
                                            onChangeKobo={(v) => {
                                                setDiscountId("");
                                                setManualDiscountKobo(v);
                                            }}
                                            placeholder="0"
                                        />
                                    </div>
                                    {options.salesChannels.length > 0 && (
                                        <div>
                                            <label className="mb-1 block text-xs text-muted-foreground">
                                                Where did they order?
                                            </label>
                                            <select
                                                value={salesChannelId}
                                                onChange={(e) => setSalesChannelId(e.target.value)}
                                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                            >
                                                <option value="">Select channel...</option>
                                                {options.salesChannels.map((ch) => (
                                                    <option key={ch.id} value={ch.id}>
                                                        {ch.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    )}
                                </div>

                                {options.discounts.length > 0 && (
                                    <div>
                                        <label className="mb-1 block text-xs text-muted-foreground">
                                            Or apply saved promo
                                        </label>
                                        <select
                                            value={discountId}
                                            onChange={(e) => setDiscountId(e.target.value)}
                                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                        >
                                            <option value="">No promo</option>
                                            {options.discounts.map((d) => (
                                                <option key={d.id} value={d.id}>
                                                    {d.name} {d.code ? `(${d.code})` : ""}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <div>
                                        <label className="mb-1 block text-xs text-muted-foreground">
                                            Order date (blank = today)
                                        </label>
                                        <input
                                            type="date"
                                            value={orderedAt}
                                            onChange={(e) => setOrderedAt(e.target.value)}
                                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                        />
                                    </div>
                                    <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground">
                                        <input
                                            type="checkbox"
                                            checked={alreadyDelivered}
                                            onChange={(e) => setAlreadyDelivered(e.target.checked)}
                                            className="h-4 w-4 rounded border-input"
                                        />
                                        Already handed over / delivered
                                    </label>
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs text-muted-foreground">
                                        Notes (private or rider instructions)
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="e.g. Call when at gate, include thank-you card..."
                                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </SlideOverSheet>
    );
}