"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    ArrowRight,
    MessageCircle,
    Minus,
    PackageSearch,
    Plus,
    Search,
    ShoppingBag,
    Trash2,
} from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { formatNairaCompact, formatPriceRange } from "@/shared/lib/formatters";
import { formatNaira } from "@/shared/lib/money";
import { cn } from "@/shared/lib/utils";
import {
    FULFILLMENT_MODE_LABELS,
    FULFILLMENT_MODES,
    resolveTieredUnitPriceKobo,
    type FulfillmentMode,
} from "../constants";
import { buildWhatsAppUrl } from "../lib/whatsapp-messages";
import {
    createStorefrontOrderAction,
    lookupPublicOrderAction,
} from "../storefront-actions";
import type { getStorefrontCheckoutCatalog } from "../storefront-queries";

export type StorefrontCatalogData = NonNullable<
    Awaited<ReturnType<typeof getStorefrontCheckoutCatalog>>
>;

type CartItem = {
    variantId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
};

type SavedActiveOrder = {
    orderCode: string;
    trackingToken: string;
    createdAt: number;
};

export function StorefrontClient({
    catalog,
}: {
    catalog: StorefrontCatalogData;
}) {
    const router = useRouter();
    const { vendor, deliveryZones, products } = catalog;
    const activeOrderKey = `vd_active_order_${vendor.slug}`;

    const enabledModes = useMemo<FulfillmentMode[]>(() => {
        const valid = vendor.fulfillmentModes.filter((m): m is FulfillmentMode =>
            (FULFILLMENT_MODES as readonly string[]).includes(m),
        );
        return valid.length > 0
            ? valid
            : ["PAY_RIDER_DIRECTLY", "DYNAMIC_QUOTE", "PICKUP"];
    }, [vendor.fulfillmentModes]);

    const variantLookup = useMemo(() => {
        const map = new Map<
            string,
            {
                productName: string;
                variant: StorefrontCatalogData["products"][number]["variants"][number];
            }
        >();
        for (const product of products) {
            for (const variant of product.variants) {
                map.set(variant.id, { productName: product.name, variant });
            }
        }
        return map;
    }, [products]);

    const [search, setSearch] = useState("");
    const [cart, setCart] = useState<CartItem[]>([]);
    const [checkoutOpen, setCheckoutOpen] = useState(false);

    // Saved active order in localStorage (survives IG/WhatsApp in-app browser reloads)
    const [savedOrder, setSavedOrder] = useState<SavedActiveOrder | null>(null);

    // Order lookup modal state
    const [lookupOpen, setLookupOpen] = useState(false);
    const [lookupCode, setLookupCode] = useState("");
    const [lookupPhone, setLookupPhone] = useState("");
    const [lookupBusy, setLookupBusy] = useState(false);

    // Checkout form state (3 essentials)
    const [customerName, setCustomerName] = useState("");
    const [customerPhone, setCustomerPhone] = useState("");
    const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>(
        enabledModes[0] ?? "PAY_RIDER_DIRECTLY",
    );
    const [deliveryZoneId, setDeliveryZoneId] = useState(
        deliveryZones[0]?.id ?? "",
    );
    const [deliveryAddress, setDeliveryAddress] = useState("");
    const [notes, setNotes] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        try {
            const raw = localStorage.getItem(activeOrderKey);
            if (!raw) return;
            const parsed = JSON.parse(raw) as SavedActiveOrder;
            // Show active order banner for up to 7 days
            if (
                parsed?.trackingToken &&
                parsed?.orderCode &&
                Date.now() - parsed.createdAt < 7 * 24 * 60 * 60 * 1000
            ) {
                setSavedOrder(parsed);
            }
        } catch {
            // ignore storage errors
        }
    }, [activeOrderKey]);

    const filteredProducts = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return products;
        return products.filter(
            (p) =>
                p.name.toLowerCase().includes(q) ||
                (p.description && p.description.toLowerCase().includes(q)) ||
                p.variants.some((v) => v.label.toLowerCase().includes(q)),
        );
    }, [search, products]);

    const cartLines = useMemo(() => {
        return cart
            .map((item) => {
                const found = variantLookup.get(item.variantId);
                if (!found) return null;
                const unitPriceKobo = resolveTieredUnitPriceKobo(
                    found.variant.sellingPriceKobo,
                    item.quantity,
                    found.variant.priceTiers,
                );
                return {
                    ...item,
                    variant: found.variant,
                    unitPriceKobo,
                    lineTotalKobo: unitPriceKobo * item.quantity,
                    tierApplied: unitPriceKobo < found.variant.sellingPriceKobo,
                };
            })
            .filter((line): line is NonNullable<typeof line> => line !== null);
    }, [cart, variantLookup]);

    const totalItemCount = useMemo(
        () => cartLines.reduce((sum, l) => sum + l.quantity, 0),
        [cartLines],
    );

    const subtotalKobo = useMemo(
        () => cartLines.reduce((sum, l) => sum + l.lineTotalKobo, 0),
        [cartLines],
    );

    const selectedZone = useMemo(
        () => deliveryZones.find((z) => z.id === deliveryZoneId) ?? null,
        [deliveryZones, deliveryZoneId],
    );

    const deliveryFeeKobo =
        fulfillmentMode === "FIXED_ZONE" ? (selectedZone?.feeKobo ?? 0) : 0;

    const grandTotalKobo = subtotalKobo + deliveryFeeKobo;

    function getQtyInCart(variantId: string) {
        return cart.find((c) => c.variantId === variantId)?.quantity ?? 0;
    }

    function adjustCart(variantId: string, delta: number) {
        const found = variantLookup.get(variantId);
        if (!found) return;
        const { variant, productName } = found;

        setCart((prev) => {
            const existing = prev.find((c) => c.variantId === variantId);
            const nextQty = (existing?.quantity ?? 0) + delta;

            if (nextQty <= 0) {
                return prev.filter((c) => c.variantId !== variantId);
            }
            if (
                variant.trackStock &&
                !variant.allowBackorder &&
                nextQty > variant.availableQuantity
            ) {
                toast.error(
                    `Only ${Math.max(0, variant.availableQuantity)} available right now.`,
                );
                return prev;
            }

            if (existing) {
                return prev.map((c) =>
                    c.variantId === variantId ? { ...c, quantity: nextQty } : c,
                );
            }

            return [
                ...prev,
                {
                    variantId,
                    productName,
                    variantLabel: variant.label,
                    quantity: nextQty,
                },
            ];
        });
    }

    const needsAddress =
        fulfillmentMode === "FIXED_ZONE" ||
        fulfillmentMode === "PAY_RIDER_DIRECTLY" ||
        fulfillmentMode === "DYNAMIC_QUOTE";

    async function handleCheckoutSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (isSubmitting || cartLines.length === 0) return;

        if (customerName.trim().length < 2) {
            toast.error("Please enter your name.");
            return;
        }
        if (customerPhone.trim().length < 7) {
            toast.error("Please enter your WhatsApp or phone number.");
            return;
        }
        if (needsAddress && !deliveryAddress.trim()) {
            toast.error("Please enter your delivery address.");
            return;
        }
        if (fulfillmentMode === "FIXED_ZONE" && !deliveryZoneId) {
            toast.error("Please select your delivery area.");
            return;
        }

        setIsSubmitting(true);
        const res = await createStorefrontOrderAction({
            slug: vendor.slug,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            fulfillmentMode,
            deliveryZoneId: fulfillmentMode === "FIXED_ZONE" ? deliveryZoneId : null,
            deliveryAddress: needsAddress ? deliveryAddress.trim() : null,
            notes: notes.trim() || null,
            items: cartLines.map((l) => ({
                variantId: l.variantId,
                quantity: l.quantity,
            })),
        });
        setIsSubmitting(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        try {
            localStorage.setItem(
                activeOrderKey,
                JSON.stringify({
                    orderCode: res.data.orderCode,
                    trackingToken: res.data.trackingToken,
                    createdAt: Date.now(),
                } satisfies SavedActiveOrder),
            );
        } catch {
            // ignore storage errors
        }

        setCart([]);
        setCheckoutOpen(false);
        toast.success(`Order ${res.data.orderCode} placed!`);
        router.push(`/${vendor.slug}/track/${res.data.trackingToken}`);
    }

    async function handleLookupSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (lookupBusy) return;
        setLookupBusy(true);
        const res = await lookupPublicOrderAction({
            slug: vendor.slug,
            orderCode: lookupCode.trim(),
            phone: lookupPhone.trim(),
        });
        setLookupBusy(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        setLookupOpen(false);
        router.push(`/${vendor.slug}/track/${res.data.trackingToken}`);
    }

    // Quiet fallback for buyers who prefer ordering on WhatsApp
    const whatsappCartFallbackUrl = useMemo(() => {
        if (!vendor.whatsappNumber) return null;
        if (cartLines.length === 0) {
            return buildWhatsAppUrl(
                vendor.whatsappNumber,
                `Hello ${vendor.businessName}, I would like to ask about your products.`,
            );
        }
        const itemLines = cartLines.map((l) => {
            const label =
                l.variantLabel && l.variantLabel !== "Default"
                    ? `${l.productName} (${l.variantLabel})`
                    : l.productName;
            return `• ${l.quantity}× ${label} — ${formatNaira(l.lineTotalKobo)}`;
        });
        const msg = [
            `Hello ${vendor.businessName}, I'd like to order:`,
            "",
            ...itemLines,
            "",
            `Estimated total: ${formatNaira(subtotalKobo)}`,
        ].join("\n");
        return buildWhatsAppUrl(vendor.whatsappNumber, msg);
    }, [vendor.whatsappNumber, vendor.businessName, cartLines, subtotalKobo]);
    return (
        <main className="min-h-screen bg-background pb-28">
            {/* Header */}
            <header className="border-b border-border bg-card">
                <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-7 sm:px-8 sm:py-10">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                            Storefront
                        </p>
                        <button
                            type="button"
                            onClick={() => setLookupOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                        >
                            <PackageSearch className="h-3.5 w-3.5" />
                            Track order
                        </button>
                    </div>

                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                        <div>
                            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                {vendor.businessName}
                            </h1>
                            {vendor.tagline && (
                                <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
                                    {vendor.tagline}
                                </p>
                            )}
                        </div>

                        {whatsappCartFallbackUrl && (
                            <a
                                href={whatsappCartFallbackUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-xs font-medium text-foreground hover:bg-secondary sm:text-sm"
                            >
                                <MessageCircle className="h-4 w-4 text-emerald-600" />
                                Chat on WhatsApp
                            </a>
                        )}
                    </div>
                </div>
            </header>

            {/* Active Order Memory Banner (survives IG / WhatsApp browser reloads) */}
            {savedOrder && (
                <div className="border-b border-emerald-200 bg-emerald-50/80">
                    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-emerald-950 sm:px-8">
                        <span>
                            You have an active order{" "}
                            <strong className="font-mono">{savedOrder.orderCode}</strong>
                        </span>
                        <Link
                            href={`/${vendor.slug}/track/${savedOrder.trackingToken}`}
                            className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline"
                        >
                            Track or upload payment
                            <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                    </div>
                </div>
            )}

            {/* Catalog Section */}
            <section className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10">
                <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                            Shop items
                        </h2>
                        <p className="text-xs text-muted-foreground sm:text-sm">
                            Tap to add items to your bag and place your order directly — no
                            account needed.
                        </p>
                    </div>

                    {products.length > 4 && (
                        <div className="relative w-full sm:max-w-xs">
                            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search items..."
                                className="w-full rounded-xl border border-input bg-card py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                            />
                        </div>
                    )}
                </div>

                {filteredProducts.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
                        <h3 className="text-base font-semibold text-foreground">
                            {products.length === 0
                                ? "This shop is getting ready"
                                : "No items match your search"}
                        </h3>
                        <p className="mt-1.5 text-sm text-muted-foreground">
                            {products.length === 0
                                ? "Items will appear here when they are ready to buy."
                                : "Try a different search word."}
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {filteredProducts.map((product) => {
                            const singleVariant = product.isSimpleProduct
                                ? product.variants[0]
                                : null;
                            const singleQty = singleVariant
                                ? getQtyInCart(singleVariant.id)
                                : 0;

                            return (
                                <article
                                    key={product.id}
                                    className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card"
                                >
                                    <div className="aspect-[4/3] bg-secondary/60">
                                        {product.imageUrl ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={product.imageUrl}
                                                alt={product.name}
                                                className="h-full w-full object-cover"
                                            />
                                        ) : (
                                            <div className="flex h-full items-center justify-center text-3xl font-semibold text-muted-foreground/50">
                                                {product.name.slice(0, 2).toUpperCase()}
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex flex-1 flex-col p-4">
                                        <h3 className="text-base font-semibold text-foreground">
                                            {product.name}
                                        </h3>
                                        {product.description && (
                                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground sm:text-sm">
                                                {product.description}
                                            </p>
                                        )}

                                        <div className="mt-3 flex items-center justify-between gap-2">
                                            <p className="money text-lg font-bold text-foreground">
                                                {formatPriceRange(
                                                    product.minSellingPriceKobo,
                                                    product.maxSellingPriceKobo,
                                                )}
                                            </p>
                                            {singleVariant && singleVariant.trackStock && (
                                                <span
                                                    className={cn(
                                                        "rounded-full px-2 py-0.5 text-[11px] font-medium",
                                                        singleVariant.isSoldOut
                                                            ? "bg-rose-50 text-rose-700"
                                                            : "bg-secondary text-muted-foreground",
                                                    )}
                                                >
                                                    {singleVariant.isSoldOut
                                                        ? "Sold out"
                                                        : `${singleVariant.availableQuantity} left`}
                                                </span>
                                            )}
                                        </div>

                                        {/* Simple product: direct Add / Stepper */}
                                        {singleVariant ? (
                                            <div className="mt-auto pt-4">
                                                {singleVariant.isSoldOut ? (
                                                    <button
                                                        type="button"
                                                        disabled
                                                        className="w-full cursor-not-allowed rounded-xl border border-border bg-muted/50 py-2.5 text-xs font-medium text-muted-foreground"
                                                    >
                                                        Out of stock
                                                    </button>
                                                ) : singleQty > 0 ? (
                                                    <div className="flex items-center justify-between rounded-xl border border-foreground bg-foreground/5 p-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => adjustCart(singleVariant.id, -1)}
                                                            aria-label="Decrease quantity"
                                                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-card text-foreground shadow-xs"
                                                        >
                                                            <Minus className="h-3.5 w-3.5" />
                                                        </button>
                                                        <span className="text-sm font-semibold text-foreground">
                                                            {singleQty} in bag
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => adjustCart(singleVariant.id, 1)}
                                                            aria-label="Increase quantity"
                                                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground text-background"
                                                        >
                                                            <Plus className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => adjustCart(singleVariant.id, 1)}
                                                        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-foreground py-2.5 text-xs font-semibold text-background transition-opacity hover:opacity-90"
                                                    >
                                                        <Plus className="h-4 w-4" />
                                                        Add to bag
                                                    </button>
                                                )}
                                            </div>
                                        ) : (
                                            /* Multi-variant product: per-variant Add / Stepper */
                                            <ul className="mt-3 space-y-2 border-t border-border pt-3">
                                                {product.variants.map((variant) => {
                                                    const qty = getQtyInCart(variant.id);
                                                    return (
                                                        <li
                                                            key={variant.id}
                                                            className="flex items-center justify-between gap-2 text-xs"
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="truncate font-medium text-foreground">
                                                                    {variant.label}
                                                                </p>
                                                                <p className="money text-muted-foreground">
                                                                    {formatNairaCompact(variant.sellingPriceKobo)}
                                                                    {variant.trackStock &&
                                                                        (variant.isSoldOut
                                                                            ? " · Sold out"
                                                                            : ` · ${variant.availableQuantity} left`)}
                                                                </p>
                                                            </div>

                                                            {variant.isSoldOut ? (
                                                                <span className="rounded-lg bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">
                                                                    Sold out
                                                                </span>
                                                            ) : qty > 0 ? (
                                                                <div className="flex items-center gap-1.5 rounded-lg border border-foreground/30 bg-background px-1 py-0.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => adjustCart(variant.id, -1)}
                                                                        className="p-1 text-foreground"
                                                                        aria-label="Remove one"
                                                                    >
                                                                        <Minus className="h-3 w-3" />
                                                                    </button>
                                                                    <span className="min-w-4 text-center font-semibold">
                                                                        {qty}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => adjustCart(variant.id, 1)}
                                                                        className="p-1 text-foreground"
                                                                        aria-label="Add one"
                                                                    >
                                                                        <Plus className="h-3 w-3" />
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => adjustCart(variant.id, 1)}
                                                                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-medium text-foreground hover:bg-secondary"
                                                                >
                                                                    <Plus className="h-3 w-3" />
                                                                    Add
                                                                </button>
                                                            )}
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Sticky Floating Bag Bar */}
            {totalItemCount > 0 && (
                <div className="fixed inset-x-0 bottom-4 z-30 px-4">
                    <div className="mx-auto max-w-xl">
                        <button
                            type="button"
                            onClick={() => setCheckoutOpen(true)}
                            className="flex w-full items-center justify-between rounded-2xl bg-foreground px-5 py-3.5 text-background shadow-xl transition-transform active:scale-[0.99]"
                        >
                            <span className="flex items-center gap-2.5 text-sm font-semibold">
                                <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-background/20 px-1.5 text-xs">
                                    {totalItemCount}
                                </span>
                                View bag & checkout
                            </span>
                            <span className="money text-sm font-bold">
                                {formatNaira(subtotalKobo)}
                            </span>
                        </button>
                    </div>
                </div>
            )}

            {/* Checkout Slide-Over Sheet */}
            <SlideOverSheet
                open={checkoutOpen}
                onClose={() => setCheckoutOpen(false)}
                title="Your Order"
                subtitle={`Ordering from ${vendor.businessName} · No account required`}
                width="lg"
                footer={
                    <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Total to pay</span>
                            <span className="money text-lg font-bold text-foreground">
                                {formatNaira(grandTotalKobo)}
                            </span>
                        </div>
                        <button
                            type="submit"
                            form="storefront-checkout-form"
                            disabled={isSubmitting || cartLines.length === 0}
                            className="w-full rounded-xl bg-foreground py-3 text-sm font-semibold text-background hover:opacity-90 disabled:opacity-50"
                        >
                            {isSubmitting
                                ? "Placing order..."
                                : `Place Order · ${formatNaira(grandTotalKobo)}`}
                        </button>
                        {whatsappCartFallbackUrl && (
                            <a
                                href={whatsappCartFallbackUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="flex w-full items-center justify-center gap-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
                            >
                                <MessageCircle className="h-3.5 w-3.5" />
                                Prefer to order on WhatsApp instead?
                            </a>
                        )}
                    </div>
                }
            >
                <form
                    id="storefront-checkout-form"
                    onSubmit={handleCheckoutSubmit}
                    className="space-y-6"
                >
                    {/* Cart Summary */}
                    <section className="space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Items in your bag
                        </h3>
                        {cartLines.length === 0 ? (
                            <p className="rounded-xl border border-border p-4 text-center text-xs text-muted-foreground">
                                Your bag is empty.
                            </p>
                        ) : (
                            <div className="divide-y divide-border rounded-xl border border-border bg-card">
                                {cartLines.map((line) => (
                                    <div
                                        key={line.variantId}
                                        className="flex items-center justify-between gap-2 p-3 text-xs"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-medium text-foreground">
                                                {line.productName}
                                                {line.variantLabel && line.variantLabel !== "Default" && (
                                                    <span className="text-muted-foreground">
                                                        {" "}
                                                        · {line.variantLabel}
                                                    </span>
                                                )}
                                            </p>
                                            <p className="money text-muted-foreground">
                                                {formatNaira(line.unitPriceKobo)} each
                                                {line.tierApplied ? " (bulk price)" : ""}
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <div className="flex items-center rounded-lg border border-input bg-background">
                                                <button
                                                    type="button"
                                                    onClick={() => adjustCart(line.variantId, -1)}
                                                    className="px-2 py-1"
                                                >
                                                    −
                                                </button>
                                                <span className="w-6 text-center font-semibold">
                                                    {line.quantity}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => adjustCart(line.variantId, 1)}
                                                    className="px-2 py-1"
                                                >
                                                    +
                                                </button>
                                            </div>
                                            <span className="money w-20 text-right font-semibold text-foreground">
                                                {formatNaira(line.lineTotalKobo)}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => adjustCart(line.variantId, -line.quantity)}
                                                aria-label="Remove item"
                                                className="p-1 text-muted-foreground hover:text-destructive"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* 3-Field Contact */}
                    <section className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Your details
                        </h3>
                        <input
                            type="text"
                            required
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="Your full name *"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm"
                        />
                        <input
                            type="tel"
                            required
                            value={customerPhone}
                            onChange={(e) => setCustomerPhone(e.target.value)}
                            placeholder="WhatsApp / Phone number (e.g. 0803...) *"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm"
                        />
                    </section>

                    {/* Delivery Mode (only vendor's enabled modes) */}
                    <section className="space-y-2.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            How should you get it?
                        </h3>

                        <div className="flex flex-wrap gap-1.5">
                            {enabledModes.map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setFulfillmentMode(mode)}
                                    className={cn(
                                        "rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                                        fulfillmentMode === mode
                                            ? "border-foreground bg-foreground text-background"
                                            : "border-border bg-card text-foreground hover:bg-secondary",
                                    )}
                                >
                                    {FULFILLMENT_MODE_LABELS[mode]}
                                </button>
                            ))}
                        </div>

                        {fulfillmentMode === "FIXED_ZONE" && deliveryZones.length > 0 && (
                            <select
                                value={deliveryZoneId}
                                onChange={(e) => setDeliveryZoneId(e.target.value)}
                                required
                                className="w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm"
                            >
                                <option value="">Select your delivery area *</option>
                                {deliveryZones.map((z) => (
                                    <option key={z.id} value={z.id}>
                                        {z.name}
                                        {z.feeKobo != null ? ` — ${formatNaira(z.feeKobo)}` : ""}
                                    </option>
                                ))}
                            </select>
                        )}

                        {fulfillmentMode === "PAY_RIDER_DIRECTLY" && (
                            <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                                You pay for your items now, and pay the dispatch rider directly
                                on delivery.
                            </p>
                        )}

                        {fulfillmentMode === "DYNAMIC_QUOTE" && (
                            <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                                {vendor.businessName} will arrange a rider and send you the
                                rider’s number and delivery fee right on your tracking page.
                            </p>
                        )}

                        {fulfillmentMode === "PICKUP" && vendor.businessAddress && (
                            <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                                Pickup address: <strong>{vendor.businessAddress}</strong>
                            </p>
                        )}

                        {needsAddress && (
                            <textarea
                                rows={2}
                                required
                                value={deliveryAddress}
                                onChange={(e) => setDeliveryAddress(e.target.value)}
                                placeholder="Delivery address & nearest landmark *"
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        )}

                        <input
                            type="text"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Any delivery note? (optional)"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                    </section>
                </form>
            </SlideOverSheet>

            {/* Lost-Tab Order Lookup Sheet */}
            <SlideOverSheet
                open={lookupOpen}
                onClose={() => setLookupOpen(false)}
                title="Track your order"
                subtitle="Enter your order code and phone number to open your live status page"
                width="md"
                footer={
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setLookupOpen(false)}
                            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="order-lookup-form"
                            disabled={lookupBusy}
                            className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50"
                        >
                            {lookupBusy ? "Searching..." : "Find Order"}
                        </button>
                    </div>
                }
            >
                <form
                    id="order-lookup-form"
                    onSubmit={handleLookupSubmit}
                    className="space-y-3"
                >
                    <div>
                        <label className="mb-1 block text-xs font-medium text-foreground">
                            Order code
                        </label>
                        <input
                            type="text"
                            required
                            value={lookupCode}
                            onChange={(e) => setLookupCode(e.target.value)}
                            placeholder="e.g. ORD-1005"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 font-mono text-sm uppercase"
                        />
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-foreground">
                            Phone number used on order
                        </label>
                        <input
                            type="tel"
                            required
                            value={lookupPhone}
                            onChange={(e) => setLookupPhone(e.target.value)}
                            placeholder="e.g. 0803 123 4567"
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                        />
                    </div>
                </form>
            </SlideOverSheet>

            <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted-foreground">
                {vendor.instagramHandle
                    ? `Follow @${vendor.instagramHandle} for updates.`
                    : `Powered by VendorDesk · ${vendor.businessName}`}
            </footer>
        </main>
    );
}