"use client";

import { useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
    createCategoryAction,
    createProductAction,
    updateProductAction,
} from "../actions";
import {
    PRODUCT_TYPE_META,
    SUGGESTED_PRODUCT_UNITS,
    type ProductStatus,
    type ProductType,
} from "../constants";
import type { CreateProductInput } from "../validators";
import {
    formatNairaCompact,
    getActionErrorMessage,
} from "@/shared/lib/formatters";
import { NairaInput } from "@/shared/components/naira-input";
import { QuantityInput } from "@/shared/components/quantity-input";
import { QuickTip } from "@/shared/components/quick-tip";
import { ProductImageUpload } from "./product-image-upload";
import { SlideOverSheet } from "./slide-over-sheet";

export type CategoryOption = {
    id: string;
    name: string;
    slug?: string;
};

export type EditableProductTarget = {
    id: string;
    name: string;
    description: string | null;
    categoryId: string | null;
    type: ProductType;
    status: ProductStatus;
    unit: string | null;
    imageUrl: string | null;
};

type ProductFormSheetProps = {
    open: boolean;
    onClose: () => void;
    categories: CategoryOption[];
    canViewCosts: boolean;
    initialProduct?: EditableProductTarget | null;
    onSuccess?: () => void;
};

type DraftTier = {
    key: string;
    minQty: string;
    unitPriceKobo: number | null;
    label: string;
};

type DraftVariant = {
    key: string;
    label: string;
    sku: string;
    sellingPriceKobo: number | null;
    costPriceKobo: number | null;
    openingStockQty: string;
    lowStockThreshold: string;
};

const SERVICE_UNITS = [
    "session",
    "hour",
    "visit",
    "booking",
    "day",
    "package",
] as const;

const TYPE_FORM_COPY: Record<
    ProductType,
    {
        namePlaceholder: string;
        priceLabel: string;
        pricePlaceholder: string;
        costLabel: string;
        optionsTitle: string;
        optionsSub: string;
        optionPlaceholder: string;
        descriptionPlaceholder: string;
        showUnit: boolean;
        showCost: boolean;
        unitPlaceholder: string;
        unitSuggestions: readonly string[];
    }
> = {
    PRODUCT: {
        namePlaceholder: "e.g. Velvet Lip Gloss, Silk Bonnet, Shea Butter",
        priceLabel: "Price customers pay",
        pricePlaceholder: "8,500",
        costLabel: "What you pay per item",
        optionsTitle: "Has sizes, shades, or scents?",
        optionsSub: "Track price and shelf stock separately for each option.",
        optionPlaceholder: "e.g. Clear, Cherry, 100ml",
        descriptionPlaceholder: "Short note about scent, size, or what's in the pack...",
        showUnit: true,
        showCost: true,
        unitPlaceholder: "e.g. bottle, pack, piece",
        unitSuggestions: SUGGESTED_PRODUCT_UNITS,
    },
    SERVICE: {
        namePlaceholder: "e.g. Knotless Braids, Hair Steam, Home Makeup",
        priceLabel: "Price your customer pays",
        pricePlaceholder: "15,000",
        costLabel: "Cost of supplies (optional)",
        optionsTitle: "Offer different packages or tiers?",
        optionsSub: "e.g. Basic, VIP, or Home service at different prices.",
        optionPlaceholder: "e.g. Studio session, Home service",
        descriptionPlaceholder: "What's included, how long it takes, or booking notes...",
        showUnit: true,
        showCost: true,
        unitPlaceholder: "e.g. session, hour, visit",
        unitSuggestions: SERVICE_UNITS,
    },
    DIGITAL: {
        namePlaceholder: "e.g. Skincare E-book, Content Calendar Template",
        priceLabel: "Price your customer pays",
        pricePlaceholder: "5,000",
        costLabel: "Cost to deliver this item",
        optionsTitle: "Offer different editions or bundles?",
        optionsSub: "e.g. PDF Guide only vs. Full Video + Templates.",
        optionPlaceholder: "e.g. Standard PDF, Full Bundle",
        descriptionPlaceholder: "What the buyer receives and how you send it (WhatsApp, email, link)...",
        showUnit: false,
        showCost: false,
        unitPlaceholder: "",
        unitSuggestions: [],
    },
};

function uid(): string {
    return Math.random().toString(36).slice(2, 9);
}

function extractCreatedCategory(data: unknown): CategoryOption | null {
    if (!data || typeof data !== "object") return null;
    const rec = data as Record<string, unknown>;
    const candidate =
        rec.category && typeof rec.category === "object"
            ? (rec.category as Record<string, unknown>)
            : rec;
    if (typeof candidate.id === "string" && typeof candidate.name === "string") {
        return {
            id: candidate.id,
            name: candidate.name,
            slug: typeof candidate.slug === "string" ? candidate.slug : undefined,
        };
    }
    return null;
}

export function ProductFormSheet({
    open,
    onClose,
    categories,
    canViewCosts,
    initialProduct = null,
    onSuccess,
}: ProductFormSheetProps) {
    const isEdit = initialProduct !== null;

    return (
        <SlideOverSheet
            open={open}
            onClose={onClose}
            title={isEdit ? `Edit · ${initialProduct.name}` : "Add item"}
            subtitle={
                isEdit
                    ? "Change the name, type, group, or description."
                    : "Start with the basics. Add a photo or choices when you’re ready."
            }
            width="lg"
        >
            {open ? (
                <ProductFormBody
                    key={initialProduct?.id ?? "new-product"}
                    categories={categories}
                    canViewCosts={canViewCosts}
                    initialProduct={initialProduct}
                    onClose={onClose}
                    onSuccess={onSuccess}
                />
            ) : null}
        </SlideOverSheet>
    );
}

function ProductFormBody({
    categories: initialCategories,
    canViewCosts,
    initialProduct,
    onClose,
    onSuccess,
}: {
    categories: CategoryOption[];
    canViewCosts: boolean;
    initialProduct: EditableProductTarget | null;
    onClose: () => void;
    onSuccess?: () => void;
}) {
    const isEdit = initialProduct !== null;

    // Core fields (Always visible)
    const [name, setName] = useState(initialProduct?.name ?? "");
    const [type, setType] = useState<ProductType>(
        initialProduct?.type ?? "PRODUCT",
    );
    const [status, setStatus] = useState<ProductStatus>(
        initialProduct?.status ?? "ACTIVE",
    );
    const [sellingPriceKobo, setSellingPriceKobo] = useState<number | null>(null);
    const [openingStockQty, setOpeningStockQty] = useState("0");

    // Progressive disclosure section
    const [creationStep, setCreationStep] = useState<1 | 2>(1);
    const [costPriceKobo, setCostPriceKobo] = useState<number | null>(null);
    const [compareAtPriceKobo, setCompareAtPriceKobo] = useState<number | null>(
        null,
    );
    const [sku, setSku] = useState("");
    const [trackStock, setTrackStock] = useState(true);
    const [allowBackorder, setAllowBackorder] = useState(false);
    const [lowStockThreshold, setLowStockThreshold] = useState("");
    const [unit, setUnit] = useState(initialProduct?.unit ?? "");
    const [description, setDescription] = useState(
        initialProduct?.description ?? "",
    );
    const [imageUrl, setImageUrl] = useState(initialProduct?.imageUrl ?? "");

    // Category + inline quick-create
    const [categoryList, setCategoryList] =
        useState<CategoryOption[]>(initialCategories);
    const [categoryId, setCategoryId] = useState(
        initialProduct?.categoryId ?? "",
    );
    const [addingCategory, setAddingCategory] = useState(false);
    const [newCategoryName, setNewCategoryName] = useState("");
    const [isCreatingCategory, startCategoryTransition] = useTransition();

    // Multi-option variants (Create mode only)
    const [hasVariants, setHasVariants] = useState(false);
    const [variants, setVariants] = useState<DraftVariant[]>([
        {
            key: uid(),
            label: "",
            sku: "",
            sellingPriceKobo: null,
            costPriceKobo: null,
            openingStockQty: "0",
            lowStockThreshold: "",
        },
        {
            key: uid(),
            label: "",
            sku: "",
            sellingPriceKobo: null,
            costPriceKobo: null,
            openingStockQty: "0",
            lowStockThreshold: "",
        },
    ]);

    // Bulk / pack pricing tiers (Simple product, create mode)
    const [priceTiers, setPriceTiers] = useState<DraftTier[]>([]);

    const [error, setError] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();
    const stepHeadingRef = useRef<HTMLHeadingElement>(null);

    const supportsStock = PRODUCT_TYPE_META[type].supportsStock;
    const copy = TYPE_FORM_COPY[type];

    // Live profit preview for simple products when cost & selling price are entered
    const profitPreview =
        canViewCosts &&
            copy.showCost &&
            !isEdit &&
            !hasVariants &&
            sellingPriceKobo !== null &&
            sellingPriceKobo > 0 &&
            costPriceKobo !== null
            ? {
                profitKobo: sellingPriceKobo - costPriceKobo,
                marginPct: Math.round(
                    ((sellingPriceKobo - costPriceKobo) / sellingPriceKobo) *
                    1000,
                ) / 10,
            }
            : null;

    function handleCreateCategory() {
        const trimmed = newCategoryName.trim();
        if (!trimmed) return;

        startCategoryTransition(async () => {
            const res = await createCategoryAction({ name: trimmed });
            if (!res.ok) {
                toast.error(getActionErrorMessage(res));
                return;
            }
            const created = extractCreatedCategory(res.data);
            if (created) {
                setCategoryList((prev) => [...prev, created]);
                setCategoryId(created.id);
            }
            setNewCategoryName("");
            setAddingCategory(false);
            toast.success(`Category "${trimmed}" added`);
        });
    }

    function handleToggleVariants(next: boolean) {
        setHasVariants(next);
        if (next && variants.length > 0 && sellingPriceKobo !== null) {
            setVariants((prev) =>
                prev.map((v, idx) =>
                    idx === 0 && v.sellingPriceKobo === null
                        ? {
                            ...v,
                            sellingPriceKobo,
                            costPriceKobo: canViewCosts ? costPriceKobo : null,
                            openingStockQty,
                        }
                        : v,
                ),
            );
        }
    }

    function advanceToStepTwo() {
        setError(null);
        if (!name.trim()) {
            setError("Add a name so you can recognise this item.");
            return;
        }
        if (!hasVariants && (sellingPriceKobo === null || sellingPriceKobo < 0)) {
            setError("Add the price you plan to sell it for.");
            return;
        }
        setCreationStep(2);
        requestAnimationFrame(() => stepHeadingRef.current?.focus());
    }

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError(null);

        // Never submit from Step 1 (e.g. pressing Enter on name/price)
        if (!isEdit && creationStep === 1) {
            advanceToStepTwo();
            return;
        }

        const trimmedName = name.trim();
        if (!trimmedName) {
            setError("Add a name so you can recognise this item.");
            return;
        }

        if (isEdit && initialProduct) {
            startTransition(async () => {
                const res = await updateProductAction({
                    productId: initialProduct.id,
                    name: trimmedName,
                    description: description.trim() || null,
                    categoryId: categoryId || null,
                    type,
                    status,
                    unit: copy.showUnit ? unit.trim() || null : null,
                    imageUrl: imageUrl.trim() || null,
                });

                if (!res.ok) {
                    setError(getActionErrorMessage(res));
                    return;
                }

                toast.success("Product updated");
                onSuccess?.();
                onClose();
            });
            return;
        }

        // Create mode validation & payload assembly
        if (!hasVariants) {
            if (sellingPriceKobo === null || sellingPriceKobo < 0) {
                setError("Enter a selling price.");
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

            const parsedTiers: NonNullable<
                NonNullable<CreateProductInput["defaultVariant"]>["priceTiers"]
            > = [];
            for (const t of priceTiers) {
                const minQty = Number.parseInt(t.minQty, 10);
                if (!Number.isInteger(minQty) || minQty < 2) {
                    setError("Bulk pack minimum quantity must be at least 2.");
                    return;
                }
                if (t.unitPriceKobo === null || t.unitPriceKobo < 0) {
                    setError("Enter a valid unit price for every pack tier.");
                    return;
                }
                parsedTiers.push({
                    minQty,
                    unitPriceKobo: t.unitPriceKobo,
                    label: t.label.trim() || null,
                });
            }

            const payload: CreateProductInput = {
                name: trimmedName,
                description: description.trim() || null,
                categoryId: categoryId || null,
                type,
                status,
                unit: copy.showUnit ? unit.trim() || null : null,
                imageUrl: imageUrl.trim() || null,
                hasVariants: false,
                defaultVariant: {
                    sku: type === "PRODUCT" ? sku.trim() || null : null,
                    sellingPriceKobo,
                    compareAtPriceKobo:
                        type === "PRODUCT" ? compareAtPriceKobo ?? null : null,
                    costPriceKobo:
                        canViewCosts && copy.showCost
                            ? (costPriceKobo ?? null)
                            : null,
                    trackStock: supportsStock ? trackStock : false,
                    allowBackorder: supportsStock ? allowBackorder : false,
                    openingStockQty:
                        supportsStock && trackStock ? parsedOpening : 0,
                    lowStockThreshold:
                        supportsStock && trackStock ? parsedThreshold : null,
                    priceTiers:
                        type === "PRODUCT" && parsedTiers.length > 0
                            ? parsedTiers
                            : undefined,
                },
            };

            startTransition(async () => {
                const res = await createProductAction(payload);
                if (!res.ok) {
                    setError(getActionErrorMessage(res));
                    return;
                }
                toast.success(`"${trimmedName}" added to your items`);
                onSuccess?.();
                onClose();
            });
            return;
        }

        // Multi-variant create path
        const builtVariants: NonNullable<CreateProductInput["variants"]> = [];
        for (let i = 0; i < variants.length; i++) {
            const v = variants[i]!;
            if (!v.label.trim()) {
                setError(`Give option #${i + 1} a name (e.g. Clear, Large).`);
                return;
            }
            if (v.sellingPriceKobo === null || v.sellingPriceKobo < 0) {
                setError(`Enter a selling price for "${v.label.trim()}".`);
                return;
            }
            const qty = Number.parseInt(v.openingStockQty || "0", 10);
            if (
                supportsStock &&
                trackStock &&
                (!Number.isInteger(qty) || qty < 0)
            ) {
                setError(`Opening stock for "${v.label.trim()}" must be 0 or more.`);
                return;
            }
            const threshold = v.lowStockThreshold.trim()
                ? Number.parseInt(v.lowStockThreshold.trim(), 10)
                : null;

            builtVariants.push({
                label: v.label.trim(),
                sku: type === "PRODUCT" ? v.sku.trim() || null : null,
                sellingPriceKobo: v.sellingPriceKobo,
                compareAtPriceKobo: null,
                costPriceKobo:
                    canViewCosts && copy.showCost
                        ? (v.costPriceKobo ?? null)
                        : null,
                trackStock: supportsStock ? trackStock : false,
                allowBackorder: supportsStock ? allowBackorder : false,
                openingStockQty: supportsStock && trackStock ? qty : 0,
                lowStockThreshold:
                    supportsStock && trackStock ? threshold : null,
            });
        }

        const payload: CreateProductInput = {
            name: trimmedName,
            description: description.trim() || null,
            categoryId: categoryId || null,
            type,
            status,
            unit: copy.showUnit ? unit.trim() || null : null,
            imageUrl: imageUrl.trim() || null,
            hasVariants: true,
            variants: builtVariants,
        };

        startTransition(async () => {
            const res = await createProductAction(payload);
            if (!res.ok) {
                setError(getActionErrorMessage(res));
                return;
            }
            toast.success(
                `"${trimmedName}" added with ${builtVariants.length} options`,
            );
            onSuccess?.();
            onClose();
        });
    }

    return (
        <form onSubmit={handleSubmit} className="space-y-5">
            {!isEdit && (
                <ol
                    aria-label="Add an item"
                    className="grid grid-cols-2 gap-2"
                >
                    {[
                        { number: 1, title: "Basics", hint: "Name and price" },
                        { number: 2, title: "Make it yours", hint: "Photo and options" },
                    ].map((step) => (
                        <li
                            key={step.number}
                            aria-current={
                                creationStep === step.number ? "step" : undefined
                            }
                            className={[
                                "rounded-xl border px-3 py-2.5",
                                creationStep === step.number
                                    ? "border-foreground/30 bg-secondary"
                                    : "border-border bg-card",
                            ].join(" ")}
                        >
                            <p className="text-xs font-semibold text-foreground">
                                {step.number}. {step.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {step.hint}
                            </p>
                        </li>
                    ))}
                </ol>
            )}

            {isEdit || creationStep === 1 ? (
                <div className="space-y-4">
                    <h3
                        ref={stepHeadingRef}
                        tabIndex={-1}
                        className="text-sm font-semibold text-foreground outline-none"
                    >
                        Start with the basics
                    </h3>
                    {/* Product Name */}
                    <div className="space-y-1.5">
                        <label
                            htmlFor="product-name"
                            className="block text-xs font-medium text-foreground"
                        >
                            Item name <span className="text-destructive">*</span>
                        </label>
                        <input
                            id="product-name"
                            type="text"
                            autoFocus={!isEdit}
                            maxLength={160}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder={copy.namePlaceholder}
                            className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                        />
                    </div>

                    {/* Product Type Pills */}
                    <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-foreground">
                            What are you selling?
                        </span>
                        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-secondary p-1">
                            {(["PRODUCT", "SERVICE", "DIGITAL"] as const).map(
                                (t) => (
                                    <button
                                        key={t}
                                        type="button"
                                        onClick={() => setType(t)}
                                        className={[
                                            "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                                            type === t
                                                ? "bg-card text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground",
                                        ].join(" ")}
                                    >
                                        {t === "PRODUCT"
                                            ? "Physical"
                                            : t === "SERVICE"
                                                ? "Service"
                                                : "Digital"}
                                    </button>
                                ),
                            )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            Physical items can have a stock count. Services and
                            digital items do not need one.
                        </p>
                    </div>


                    {/* Fulfillment Style (Create mode, physical items) */}
                    {!isEdit && supportsStock && (
                        <div className="space-y-1.5">
                            <span className="block text-xs font-medium text-foreground">
                                How do you fulfill this item?
                            </span>
                            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-secondary p-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setTrackStock(true);
                                        setAllowBackorder(false);
                                    }}
                                    className={[
                                        "rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                                        trackStock
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground",
                                    ].join(" ")}
                                >
                                    I have it on ground
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setTrackStock(false);
                                        setAllowBackorder(false);
                                        setOpeningStockQty("0");
                                    }}
                                    className={[
                                        "rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
                                        !trackStock
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground",
                                    ].join(" ")}
                                >
                                    Made / ordered after pay
                                </button>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                                {trackStock
                                    ? "We’ll track shelf count and warn you when stock runs low."
                                    : "Customers can order anytime without hitting a “Sold out” block."}
                            </p>
                        </div>
                    )}

                    {/* Quick Price & Opening Stock (Create mode, simple product) */}
                    {!isEdit && !hasVariants && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                <label
                                    htmlFor="product-selling-price"
                                    className="block text-xs font-medium text-foreground"
                                >
                                    {copy.priceLabel}{" "}
                                    <span className="text-destructive">*</span>
                                </label>
                                <NairaInput
                                    id="product-selling-price"
                                    valueKobo={sellingPriceKobo}
                                    onChangeKobo={setSellingPriceKobo}
                                    placeholder={copy.pricePlaceholder}
                                />
                            </div>

                            {supportsStock && trackStock && (
                                <div className="space-y-1.5">
                                    <label
                                        htmlFor="product-opening-stock"
                                        className="block text-xs font-medium text-foreground"
                                    >
                                        How many do you have now?
                                    </label>
                                    <QuantityInput
                                        id="product-opening-stock"
                                        value={openingStockQty}
                                        onChange={setOpeningStockQty}
                                        className="money w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus:border-foreground/50 focus:outline-none focus:ring-2 focus:ring-ring/20"
                                    />
                                    <p className="text-[11px] text-muted-foreground">
                                        This is your starting count. Adding it here won&apos;t change your money balance.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            ) : null}

            {isEdit || creationStep === 2 ? (
                <div className="space-y-5 rounded-2xl border border-border bg-secondary/20 p-4">
                    {!isEdit && (
                        <>
                            <div>
                                <h3
                                    ref={stepHeadingRef}
                                    tabIndex={-1}
                                    className="text-sm font-semibold text-foreground outline-none"
                                >
                                    A preview of your item
                                </h3>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    This is how it can look in your items list and
                                    public shop. You can
                                    change these details later.
                                </p>
                            </div>
                            <article className="overflow-hidden rounded-xl border border-border bg-card">
                                <div className="flex aspect-[16/7] items-center justify-center overflow-hidden bg-secondary/60">
                                    {imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={imageUrl}
                                            alt=""
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <span className="text-3xl font-semibold text-muted-foreground/50">
                                            {name.trim()
                                                ? name.trim().slice(0, 2).toUpperCase()
                                                : "?"}
                                        </span>
                                    )}
                                </div>
                                <div className="p-3">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                        {name.trim() || "Your item name"}
                                    </p>
                                    <p className="money mt-1 text-sm font-bold text-foreground">
                                        {sellingPriceKobo === null
                                            ? "Add a price"
                                            : formatNairaCompact(sellingPriceKobo)}
                                    </p>
                                    {description.trim() && (
                                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                                            {description}
                                        </p>
                                    )}
                                </div>
                            </article>
                        </>
                    )}
                    {/* Product Photo */}
                    <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-foreground">
                            Photo{" "}
                            <span className="font-normal text-muted-foreground">
                                (optional)
                            </span>
                        </span>
                        <ProductImageUpload
                            value={imageUrl}
                            onChange={setImageUrl}
                            disabled={isPending}
                        />
                    </div>

                    {/* Cost Price (OWNER / ACCOUNTANT only, simple create) */}
                    {!isEdit &&
                        !hasVariants &&
                        canViewCosts &&
                        copy.showCost && (
                            <div className="space-y-1.5">
                                <label
                                    htmlFor="product-cost-price"
                                    className="block text-xs font-medium text-foreground"
                                >
                                    {copy.costLabel}{" "}
                                    <span className="font-normal text-muted-foreground">
                                        (optional — leave blank if unsure)
                                    </span>
                                </label>
                                <NairaInput
                                    id="product-cost-price"
                                    valueKobo={costPriceKobo}
                                    onChangeKobo={setCostPriceKobo}
                                    placeholder="4,200"
                                />
                                {costPriceKobo !== null && costPriceKobo > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            Set a selling price:
                                        </span>
                                        {(
                                            [
                                                { label: "+30%", mult: 1.3 },
                                                { label: "+50%", mult: 1.5 },
                                                { label: "2×", mult: 2 },
                                            ] as const
                                        ).map((preset) => {
                                            const suggested = Math.round(
                                                costPriceKobo * preset.mult,
                                            );
                                            return (
                                                <button
                                                    key={preset.label}
                                                    type="button"
                                                    onClick={() =>
                                                        setSellingPriceKobo(suggested)
                                                    }
                                                    className="money rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-foreground/40 hover:bg-secondary"
                                                >
                                                    {preset.label} (
                                                    {formatNairaCompact(suggested)})
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                                {profitPreview && (
                                    <p
                                        className={[
                                            "money text-[11px] font-medium",
                                            profitPreview.profitKobo < 0
                                                ? "text-destructive"
                                                : "text-success",
                                        ].join(" ")}
                                    >
                                        {profitPreview.profitKobo < 0
                                            ? `About ${formatNairaCompact(Math.abs(profitPreview.profitKobo))} less than the item cost at this price.`
                                            : `About ${formatNairaCompact(profitPreview.profitKobo)} left after item cost (${profitPreview.marginPct}% of the price).`}
                                    </p>
                                )}
                                {profitPreview && (
                                    <QuickTip>
                                        This is a guide, not a promise. It subtracts
                                        the item cost only—not delivery, ads, or
                                        other business expenses.
                                    </QuickTip>
                                )}
                            </div>
                        )}

                    {/* Category + Inline Quick-Create */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <label
                                htmlFor="product-category"
                                className="text-xs font-medium text-foreground"
                            >
                                Category
                            </label>
                            <button
                                type="button"
                                onClick={() => setAddingCategory((p) => !p)}
                                className="text-[11px] font-medium text-accent-foreground hover:underline"
                            >
                                {addingCategory ? "Cancel" : "+ New category"}
                            </button>
                        </div>

                        {addingCategory ? (
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={newCategoryName}
                                    onChange={(e) =>
                                        setNewCategoryName(e.target.value)
                                    }
                                    placeholder="e.g. Lip Care, Perfumes"
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground focus:border-foreground/50 focus:outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={handleCreateCategory}
                                    disabled={
                                        isCreatingCategory ||
                                        !newCategoryName.trim()
                                    }
                                    className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground disabled:opacity-50"
                                >
                                    {isCreatingCategory ? "Adding..." : "Add"}
                                </button>
                            </div>
                        ) : (
                            <select
                                id="product-category"
                                value={categoryId}
                                onChange={(e) => setCategoryId(e.target.value)}
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground"
                            >
                                <option value="">No category</option>
                                {categoryList.map((cat) => (
                                    <option key={cat.id} value={cat.id}>
                                        {cat.name}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {/* Unit with quick-pick chips */}
                    {copy.showUnit && (
                        <div className="space-y-1.5">
                            <label
                                htmlFor="product-unit"
                                className="block text-xs font-medium text-foreground"
                            >
                                Unit{" "}
                                <span className="font-normal text-muted-foreground">
                                    (optional)
                                </span>
                            </label>
                            <input
                                id="product-unit"
                                type="text"
                                maxLength={40}
                                value={unit}
                                onChange={(e) => setUnit(e.target.value)}
                                placeholder={copy.unitPlaceholder}
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                            />
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {copy.unitSuggestions.map((u) => (
                                    <button
                                        key={u}
                                        type="button"
                                        onClick={() => setUnit(u)}
                                        className={[
                                            "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                                            unit === u
                                                ? "border-foreground bg-foreground text-primary-foreground"
                                                : "border-border bg-card text-muted-foreground hover:text-foreground",
                                        ].join(" ")}
                                    >
                                        {u}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Multi-Option / Variants Toggle (Create mode) */}
                    {!isEdit && (
                        <div className="space-y-3 border-t border-border pt-3">
                            <label className="flex cursor-pointer items-center justify-between gap-3">
                                <div>
                                    <span className="block text-xs font-medium text-foreground">
                                        {copy.optionsTitle}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground">
                                        {copy.optionsSub}
                                    </span>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={hasVariants}
                                    onChange={(e) =>
                                        handleToggleVariants(e.target.checked)
                                    }
                                    className="h-4 w-4 rounded border-input accent-foreground"
                                />
                            </label>

                            {hasVariants && (
                                <div className="space-y-2.5">
                                    {variants.map((v, idx) => (
                                        <div
                                            key={v.key}
                                            className="space-y-2 rounded-xl border border-border bg-card p-3"
                                        >
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={v.label}
                                                    onChange={(e) =>
                                                        setVariants((prev) =>
                                                            prev.map((item) =>
                                                                item.key === v.key
                                                                    ? {
                                                                        ...item,
                                                                        label: e.target.value,
                                                                    }
                                                                    : item,
                                                            ),
                                                        )
                                                    }
                                                    placeholder={`Option ${idx + 1} (${copy.optionPlaceholder})`}
                                                    className="w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs font-medium text-foreground focus:border-foreground/50 focus:outline-none"
                                                />
                                                {variants.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setVariants((prev) =>
                                                                prev.filter(
                                                                    (item) =>
                                                                        item.key !== v.key,
                                                                ),
                                                            )
                                                        }
                                                        aria-label="Remove option"
                                                        className="rounded-lg p-1.5 text-muted-foreground hover:text-destructive"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>

                                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                                <div>
                                                    <span className="mb-1 block text-[10px] font-medium text-muted-foreground">
                                                        Price customers pay *
                                                    </span>
                                                    <NairaInput
                                                        compact
                                                        valueKobo={v.sellingPriceKobo}
                                                        onChangeKobo={(kobo) =>
                                                            setVariants((prev) =>
                                                                prev.map((item) =>
                                                                    item.key === v.key
                                                                        ? {
                                                                            ...item,
                                                                            sellingPriceKobo: kobo,
                                                                        }
                                                                        : item,
                                                                ),
                                                            )
                                                        }
                                                    />
                                                </div>

                                                {canViewCosts && copy.showCost && (
                                                    <div>
                                                        <span className="mb-1 block text-[10px] font-medium text-muted-foreground">
                                                            What you pay (optional)
                                                        </span>
                                                        <NairaInput
                                                            compact
                                                            valueKobo={v.costPriceKobo}
                                                            onChangeKobo={(kobo) =>
                                                                setVariants((prev) =>
                                                                    prev.map((item) =>
                                                                        item.key === v.key
                                                                            ? {
                                                                                ...item,
                                                                                costPriceKobo: kobo,
                                                                            }
                                                                            : item,
                                                                    ),
                                                                )
                                                            }
                                                        />
                                                    </div>
                                                )}

                                                {supportsStock && trackStock && (
                                                    <div>
                                                        <span className="mb-1 block text-[10px] font-medium text-muted-foreground">
                                                            How many you have now
                                                        </span>
                                                        <QuantityInput
                                                            value={v.openingStockQty}
                                                            onChange={(value) =>
                                                                setVariants((prev) =>
                                                                    prev.map((item) =>
                                                                        item.key === v.key
                                                                            ? {
                                                                                ...item,
                                                                                openingStockQty:
                                                                                    value,
                                                                            }
                                                                            : item,
                                                                    ),
                                                                )
                                                            }
                                                            className="money w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ))}

                                    <button
                                        type="button"
                                        onClick={() =>
                                            setVariants((prev) => [
                                                ...prev,
                                                {
                                                    key: uid(),
                                                    label: "",
                                                    sku: "",
                                                    sellingPriceKobo,
                                                    costPriceKobo: canViewCosts
                                                        ? costPriceKobo
                                                        : null,
                                                    openingStockQty: "0",
                                                    lowStockThreshold: "",
                                                },
                                            ])
                                        }
                                        className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                                    >
                                        <Plus className="h-3.5 w-3.5" />
                                        Add another option
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Simple Product Extra Rules & Pack Prices */}
                    {!isEdit && !hasVariants && (
                        <div className="space-y-3 border-t border-border pt-3">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                        Old / slash-through price (optional)
                                    </label>
                                    <NairaInput
                                        compact
                                        valueKobo={compareAtPriceKobo}
                                        onChangeKobo={setCompareAtPriceKobo}
                                        placeholder="10,000"
                                    />
                                </div>
                                {type === "PRODUCT" && (
                                    <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                            Item code (optional)
                                        </label>
                                        <input
                                            type="text"
                                            maxLength={64}
                                            value={sku}
                                            onChange={(e) => setSku(e.target.value)}
                                            placeholder="e.g. VLG-01"
                                            className="w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground"
                                        />
                                    </div>
                                )}
                            </div>

                            {supportsStock && trackStock && (
                                <div className="space-y-1">
                                    <label className="block text-[11px] font-medium text-muted-foreground">
                                        Warn me when stock drops to (optional)
                                    </label>
                                    <QuantityInput
                                        value={lowStockThreshold}
                                        onChange={setLowStockThreshold}
                                        placeholder="e.g. 5"
                                        className="money w-36 rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground"
                                    />
                                </div>
                            )}

                            {/* Bulk / Pack Pricing */}
                            {type === "PRODUCT" && (
                                <div className="space-y-2 pt-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-medium text-foreground">
                                            Price for larger orders{" "}
                                            <span className="font-normal text-muted-foreground">
                                                (optional)
                                            </span>
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPriceTiers((prev) => [
                                                    ...prev,
                                                    {
                                                        key: uid(),
                                                        minQty: "6",
                                                        unitPriceKobo: null,
                                                        label: "",
                                                    },
                                                ])
                                            }
                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-foreground hover:underline"
                                        >
                                            <Plus className="h-3 w-3" />
                                            Add a quantity price
                                        </button>
                                    </div>

                                    {priceTiers.map((tier) => {
                                        const parsedMinQty = Number.parseInt(tier.minQty, 10);
                                        const validQty =
                                            Number.isInteger(parsedMinQty) && parsedMinQty >= 2;
                                        const packTotalKobo =
                                            validQty && tier.unitPriceKobo !== null
                                                ? parsedMinQty * tier.unitPriceKobo
                                                : null;
                                        const higherThanRetail =
                                            sellingPriceKobo !== null &&
                                            tier.unitPriceKobo !== null &&
                                            tier.unitPriceKobo >= sellingPriceKobo;

                                        return (
                                            <div key={tier.key} className="space-y-1">
                                                <div className="grid grid-cols-12 items-center gap-2">
                                                    <div className="col-span-3">
                                                        <QuantityInput
                                                            min={2}
                                                            value={tier.minQty}
                                                            onChange={(value) =>
                                                                setPriceTiers((prev) =>
                                                                    prev.map((t) =>
                                                                        t.key === tier.key
                                                                            ? { ...t, minQty: value }
                                                                            : t,
                                                                    ),
                                                                )
                                                            }
                                                            placeholder="6+"
                                                            className="money w-full rounded-lg border border-input bg-card px-2 py-1.5 text-xs text-foreground"
                                                        />
                                                    </div>
                                                    <div className="col-span-4">
                                                        <NairaInput
                                                            compact
                                                            valueKobo={tier.unitPriceKobo}
                                                            onChangeKobo={(kobo) =>
                                                                setPriceTiers((prev) =>
                                                                    prev.map((t) =>
                                                                        t.key === tier.key
                                                                            ? { ...t, unitPriceKobo: kobo }
                                                                            : t,
                                                                    ),
                                                                )
                                                            }
                                                            placeholder="Price each"
                                                        />
                                                    </div>
                                                    <div className="col-span-4">
                                                        <input
                                                            type="text"
                                                            value={tier.label}
                                                            onChange={(e) =>
                                                                setPriceTiers((prev) =>
                                                                    prev.map((t) =>
                                                                        t.key === tier.key
                                                                            ? { ...t, label: e.target.value }
                                                                            : t,
                                                                    ),
                                                                )
                                                            }
                                                            placeholder="e.g. Half dozen"
                                                            className="w-full rounded-lg border border-input bg-card px-2 py-1.5 text-xs text-foreground"
                                                        />
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setPriceTiers((prev) =>
                                                                prev.filter(
                                                                    (t) => t.key !== tier.key,
                                                                ),
                                                            )
                                                        }
                                                        className="col-span-1 flex justify-center text-muted-foreground hover:text-destructive"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                                {packTotalKobo !== null && tier.unitPriceKobo !== null && (
                                                    <p
                                                        className={[
                                                            "money text-[11px]",
                                                            higherThanRetail
                                                                ? "font-medium text-amber-700"
                                                                : "text-muted-foreground",
                                                        ].join(" ")}
                                                    >
                                                        {higherThanRetail
                                                            ? `Heads up: enter price per item, not pack total (${formatNairaCompact(tier.unitPriceKobo)} each = ${formatNairaCompact(packTotalKobo)} for ${parsedMinQty}).`
                                                            : `Customer pays ${formatNairaCompact(tier.unitPriceKobo)} each · ${formatNairaCompact(packTotalKobo)} total for ${parsedMinQty}`}
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Stock Rules (Create mode, physical items) */}
                    {!isEdit && supportsStock && (
                        <div className="space-y-2 border-t border-border pt-3">
                            <label className="flex cursor-pointer items-center justify-between text-xs text-foreground">
                                <span>Track shelf stock for this item</span>
                                <input
                                    type="checkbox"
                                    checked={trackStock}
                                    onChange={(e) =>
                                        setTrackStock(e.target.checked)
                                    }
                                    className="h-4 w-4 rounded border-input accent-foreground"
                                />
                            </label>
                            {trackStock && (
                                <label className="flex cursor-pointer items-center justify-between text-xs text-foreground">
                                    <span>Allow orders even when stock hits 0</span>
                                    <input
                                        type="checkbox"
                                        checked={allowBackorder}
                                        onChange={(e) =>
                                            setAllowBackorder(e.target.checked)
                                        }
                                        className="h-4 w-4 rounded border-input accent-foreground"
                                    />
                                </label>
                            )}
                        </div>
                    )}

                    {/* Status and Description */}
                    <div className="space-y-3 border-t border-border pt-3">
                        <div className="space-y-1">
                            <label
                                htmlFor="product-status"
                                className="block text-xs font-medium text-foreground"
                            >
                                Status
                            </label>
                            <select
                                id="product-status"
                                value={status}
                                onChange={(e) =>
                                    setStatus(e.target.value as ProductStatus)
                                }
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground"
                            >
                                <option value="ACTIVE">Active (ready to sell)</option>
                                <option value="DRAFT">Draft (hidden for now)</option>
                                {isEdit && (
                                    <option value="ARCHIVED">Archived</option>
                                )}
                            </select>
                        </div>

                        <div className="space-y-1">
                            <label
                                htmlFor="product-description"
                                className="block text-xs font-medium text-foreground"
                            >
                                Description{" "}
                                <span className="font-normal text-muted-foreground">
                                    (optional)
                                </span>
                            </label>
                            <textarea
                                id="product-description"
                                rows={2}
                                maxLength={2000}
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder={copy.descriptionPlaceholder}
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-foreground/50 focus:outline-none"
                            />
                        </div>

                    </div>
                </div>
            ) : null}

            {error && (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                    {error}
                </p>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between gap-2 pt-2">
                {!isEdit && creationStep === 2 ? (
                    <button
                        type="button"
                        onClick={() => {
                            setError(null);
                            setCreationStep(1);
                            requestAnimationFrame(() =>
                                stepHeadingRef.current?.focus(),
                            );
                        }}
                        disabled={isPending}
                        className="min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-secondary"
                    >
                        Back
                    </button>
                ) : (
                    <span />
                )}
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isPending}
                        className="min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-secondary"
                    >
                        Cancel
                    </button>
                    {!isEdit && creationStep === 1 ? (
                        <button
                            key="continue-step-1"
                            type="button"
                            onClick={advanceToStepTwo}
                            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                        >
                            Continue
                        </button>
                    ) : (
                        <button
                            key="submit-product"
                            type="submit"
                            disabled={isPending}
                            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                            {isPending
                                ? "Saving..."
                                : isEdit
                                    ? "Save changes"
                                    : "Add item"}
                        </button>
                    )}
                </div>
            </div>
        </form>
    );
}