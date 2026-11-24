export const CAPTURE_METHODS = ["MANUAL", "STOREFRONT", "AI_PASTE"] as const;
export type CaptureMethod = (typeof CAPTURE_METHODS)[number];

export const FULFILLMENT_MODES = [
    "FIXED_ZONE",
    "PAY_RIDER_DIRECTLY",
    "DYNAMIC_QUOTE",
    "PICKUP",
    "DIGITAL_OR_SERVICE",
] as const;
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number];

export const PAYMENT_STATUSES = [
    "UNPAID",
    "PART_PAID",
    "PAID",
    "PART_REFUNDED",
    "REFUNDED",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const FULFILLMENT_STATUSES = [
    "UNFULFILLED",
    "DISPATCHED",
    "COMPLETED",
    "CANCELLED",
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

export const ORDER_STOCK_STATES = ["NONE", "RESERVED", "DEDUCTED"] as const;
export type OrderStockState = (typeof ORDER_STOCK_STATES)[number];

export const PAYMENT_METHODS = [
    "BANK_TRANSFER",
    "CASH",
    "POS",
    "PAYSTACK",
    "OTHER",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DISCOUNT_TYPES = ["PERCENTAGE", "FIXED_AMOUNT"] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

// Plain-language UI labels
export const FULFILLMENT_MODE_LABELS: Record<FulfillmentMode, string> = {
    FIXED_ZONE: "Delivery (fixed zone)",
    PAY_RIDER_DIRECTLY: "Customer pays rider",
    DYNAMIC_QUOTE: "Delivery (custom fee)",
    PICKUP: "Pickup",
    DIGITAL_OR_SERVICE: "Digital / Service",
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
    UNPAID: "Unpaid",
    PART_PAID: "Part-paid",
    PAID: "Paid",
    PART_REFUNDED: "Part-refunded",
    REFUNDED: "Refunded",
};

export const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
    UNFULFILLED: "Pending",
    DISPATCHED: "Dispatched",
    COMPLETED: "Delivered",
    CANCELLED: "Cancelled",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
    BANK_TRANSFER: "Bank transfer",
    CASH: "Cash",
    POS: "POS",
    PAYSTACK: "Paystack",
    OTHER: "Other",
};

// Allowed fulfillment status moves (CANCELLED is terminal)
export const ALLOWED_FULFILLMENT_TRANSITIONS: Record<
    FulfillmentStatus,
    readonly FulfillmentStatus[]
> = {
    UNFULFILLED: ["DISPATCHED", "COMPLETED", "CANCELLED"],
    DISPATCHED: ["COMPLETED", "CANCELLED"],
    COMPLETED: ["CANCELLED"],
    CANCELLED: [],
};

export function canTransitionFulfillment(
    from: FulfillmentStatus,
    to: FulfillmentStatus,
): boolean {
    return ALLOWED_FULFILLMENT_TRANSITIONS[from].includes(to);
}

/**
 * Formats an order code like "ORD-1001".
 */
export function formatOrderCode(prefix: string, seq: number): string {
    const cleanPrefix = prefix.trim().toUpperCase() || "ORD";
    return `${cleanPrefix}-${seq}`;
}

/**
 * Matches Postgres check: line_total_kobo = (quantity * unit_price_kobo) - discount_kobo
 */
export function calculateLineTotalKobo(
    quantity: number,
    unitPriceKobo: number,
    discountKobo = 0,
): number {
    return quantity * unitPriceKobo - discountKobo;
}

/**
 * Matches Postgres check: total_kobo = subtotal_kobo - discount_kobo + tax_kobo + delivery_fee_kobo
 */
export function calculateOrderTotals(input: {
    lineTotalsKobo: number[];
    discountKobo?: number;
    taxKobo?: number;
    deliveryFeeKobo?: number;
}): {
    subtotalKobo: number;
    discountKobo: number;
    taxKobo: number;
    deliveryFeeKobo: number;
    totalKobo: number;
} {
    const subtotalKobo = input.lineTotalsKobo.reduce((sum, n) => sum + n, 0);
    const discountKobo = input.discountKobo ?? 0;
    const taxKobo = input.taxKobo ?? 0;
    const deliveryFeeKobo = input.deliveryFeeKobo ?? 0;
    const totalKobo = subtotalKobo - discountKobo + taxKobo + deliveryFeeKobo;

    return {
        subtotalKobo,
        discountKobo,
        taxKobo,
        deliveryFeeKobo,
        totalKobo,
    };
}

/**
 * Derives the exact payment status from order money columns.
 */
export function derivePaymentStatus(
    totalKobo: number,
    amountPaidKobo: number,
    amountRefundedKobo = 0,
): PaymentStatus {
    if (amountRefundedKobo > 0) {
        return amountRefundedKobo >= amountPaidKobo ? "REFUNDED" : "PART_REFUNDED";
    }
    if (totalKobo === 0) return "PAID";
    if (amountPaidKobo <= 0) return "UNPAID";
    if (amountPaidKobo >= totalKobo) return "PAID";
    return "PART_PAID";
}

/**
 * Picks the best matching bulk tier price for a given quantity,
 * falling back to the variant's base selling price.
 */
export function resolveTieredUnitPriceKobo(
    basePriceKobo: number,
    quantity: number,
    priceTiers: ReadonlyArray<{ minQty: number; unitPriceKobo: number }>,
): number {
    let matchedMinQty = 0;
    let unitPriceKobo = basePriceKobo;

    for (const tier of priceTiers) {
        if (quantity >= tier.minQty && tier.minQty > matchedMinQty) {
            matchedMinQty = tier.minQty;
            unitPriceKobo = tier.unitPriceKobo;
        }
    }

    return unitPriceKobo;
}

/**
 * Normalizes optional phone numbers: trims whitespace, collapses spaces,
 * and returns null for empty strings so DB non-blank checks never trip.
 */
export function normalizeCustomerPhone(
    phone: string | null | undefined,
): string | null {
    if (!phone) return null;
    const cleaned = phone.trim().replace(/\s+/g, "");
    return cleaned.length > 0 ? cleaned : null;
}

/**
 * Normalizes optional Instagram handles: strips leading "@", lowercases,
 * and returns null for empty strings so "@Ada" and "ada" resolve to the same buyer.
 */
export function normalizeInstagramHandle(
    handle: string | null | undefined,
): string | null {
    if (!handle) return null;
    const cleaned = handle.trim().replace(/^@+/, "").toLowerCase();
    return cleaned.length > 0 ? cleaned : null;
}