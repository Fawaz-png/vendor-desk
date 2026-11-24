import {
    FULFILLMENT_MODE_LABELS,
    PAYMENT_STATUS_LABELS,
    type FulfillmentMode,
    type PaymentStatus,
} from "../constants";

function formatNaira(kobo: number): string {
    const naira = kobo / 100;
    return `₦${naira.toLocaleString("en-NG", {
        minimumFractionDigits: naira % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
    })}`;
}

/**
 * Normalizes Nigerian numbers for wa.me links:
 * "0803 123 4567" -> "2348031234567", "+234..." -> "234..."
 */
export function toWhatsAppPhone(phone: string | null | undefined): string | null {
    if (!phone) return null;
    const digits = phone.replace(/\D/g, "");
    if (!digits) return null;
    if (digits.length === 11 && digits.startsWith("0")) {
        return `234${digits.slice(1)}`;
    }
    if (digits.length >= 10) {
        return digits;
    }
    return null;
}

export function buildWhatsAppUrl(
    phone: string | null | undefined,
    message: string,
): string {
    const normalized = toWhatsAppPhone(phone);
    const encoded = encodeURIComponent(message);
    return normalized
        ? `https://wa.me/${normalized}?text=${encoded}`
        : `https://wa.me/?text=${encoded}`;
}

export interface ReceiptMessageInput {
    businessName: string;
    orderCode: string;
    customerName: string;
    orderedAt: Date | string;
    items: ReadonlyArray<{
        itemNameSnapshot: string;
        variantLabelSnapshot: string | null;
        quantity: number;
        lineTotalKobo: number;
    }>;
    subtotalKobo: number;
    discountKobo: number;
    deliveryFeeKobo: number;
    totalKobo: number;
    amountPaidKobo: number;
    paymentStatus: PaymentStatus;
    fulfillmentMode: FulfillmentMode;
    riderFeeKobo?: number | null;
    receiptFooterNote?: string | null;
}

export function buildWhatsAppReceiptMessage(input: ReceiptMessageInput): string {
    const balanceDueKobo = Math.max(0, input.totalKobo - input.amountPaidKobo);
    const dateStr = new Intl.DateTimeFormat("en-NG", {
        dateStyle: "medium",
        timeZone: "Africa/Lagos",
    }).format(new Date(input.orderedAt));

    const lines: string[] = [
        `*${input.businessName.toUpperCase()} — RECEIPT*`,
        `Order: *${input.orderCode}* · ${dateStr}`,
        `Customer: ${input.customerName}`,
        "",
        "*Items:*",
    ];

    for (const item of input.items) {
        const label = item.variantLabelSnapshot
            ? `${item.itemNameSnapshot} (${item.variantLabelSnapshot})`
            : item.itemNameSnapshot;
        lines.push(
            `• ${item.quantity}× ${label} — ${formatNaira(item.lineTotalKobo)}`,
        );
    }

    lines.push("");
    if (input.discountKobo > 0) {
        lines.push(`Discount: -${formatNaira(input.discountKobo)}`);
    }
    if (input.deliveryFeeKobo > 0) {
        lines.push(`Delivery: ${formatNaira(input.deliveryFeeKobo)}`);
    } else if (input.fulfillmentMode === "PAY_RIDER_DIRECTLY") {
        lines.push(
            input.riderFeeKobo
                ? `Delivery: ${formatNaira(input.riderFeeKobo)} (pay rider directly)`
                : `Delivery: Pay rider directly`,
        );
    }

    lines.push(`*Total: ${formatNaira(input.totalKobo)}*`);
    lines.push(
        `Paid: ${formatNaira(input.amountPaidKobo)} (${PAYMENT_STATUS_LABELS[input.paymentStatus]})`,
    );

    if (balanceDueKobo > 0) {
        lines.push(`*Balance due: ${formatNaira(balanceDueKobo)}*`);
    }

    lines.push("");
    lines.push(
        input.receiptFooterNote?.trim() || "Thank you for your patronage!",
    );

    return lines.join("\n");
}

export function buildPaymentReminderMessage(input: {
    businessName: string;
    orderCode: string;
    customerName: string;
    totalKobo: number;
    amountPaidKobo: number;
    balanceDueKobo: number;
    accountDetails?: {
        bankName: string | null;
        accountNumber: string | null;
        accountName?: string | null;
    } | null;
}): string {
    const lines = [
        `Hi ${input.customerName},`,
        `Just a quick reminder regarding your order *${input.orderCode}* with *${input.businessName}*.`,
        "",
        `Order total: ${formatNaira(input.totalKobo)}`,
        ...(input.amountPaidKobo > 0
            ? [`Paid so far: ${formatNaira(input.amountPaidKobo)}`]
            : []),
        `*Balance remaining: ${formatNaira(input.balanceDueKobo)}*`,
    ];

    if (input.accountDetails?.accountNumber) {
        lines.push("");
        lines.push("Payment details:");
        if (input.accountDetails.bankName) {
            lines.push(`Bank: ${input.accountDetails.bankName}`);
        }
        lines.push(`Account No: ${input.accountDetails.accountNumber}`);
        if (input.accountDetails.accountName) {
            lines.push(`Account Name: ${input.accountDetails.accountName}`);
        }
    }

    lines.push("");
    lines.push("Please send a screenshot once done. Thank you!");
    return lines.join("\n");
}

export function buildRiderDispatchMessage(input: {
    orderCode: string;
    vendorName: string;
    pickupAddress: string | null;
    customerName: string;
    customerPhone: string | null;
    deliveryAddress: string | null;
    deliveryZoneName: string | null;
    fulfillmentMode: FulfillmentMode;
    riderFeeKobo?: number | null;
    items: ReadonlyArray<{
        itemNameSnapshot: string;
        variantLabelSnapshot: string | null;
        quantity: number;
    }>;
}): string {
    const itemSummary = input.items
        .map((i) =>
            i.variantLabelSnapshot
                ? `${i.quantity}× ${i.itemNameSnapshot} (${i.variantLabelSnapshot})`
                : `${i.quantity}× ${i.itemNameSnapshot}`,
        )
        .join(", ");

    const feeNote =
        input.fulfillmentMode === "PAY_RIDER_DIRECTLY"
            ? input.riderFeeKobo
                ? `Receiver pays rider ${formatNaira(input.riderFeeKobo)}`
                : "Receiver pays rider on delivery"
            : FULFILLMENT_MODE_LABELS[input.fulfillmentMode];

    const lines = [
        `*DISPATCH — ${input.orderCode}*`,
        `Pickup: ${input.pickupAddress?.trim() || input.vendorName}`,
        `Dropoff: ${input.deliveryAddress?.trim() || input.deliveryZoneName || "Confirm address"}`,
        `Receiver: ${input.customerName}${input.customerPhone ? ` (${input.customerPhone})` : ""}`,
        `Package: ${itemSummary}`,
        `Delivery fee: ${feeNote}`,
    ];

    return lines.join("\n");
}

export function buildBuyerRiderDetailsMessage(input: {
    businessName: string;
    orderCode: string;
    customerName: string;
    riderName: string | null;
    riderPhone: string | null;
    riderFeeKobo: number | null;
    deliveryFeeKobo: number;
    balanceDueKobo: number;
    estimatedDeliveryNote: string | null;
}): string {
    const lines = [
        `Hi ${input.customerName}, your order *${input.orderCode}* from *${input.businessName}* is on the way!`,
        "",
    ];

    if (input.riderName || input.riderPhone) {
        lines.push(
            `Rider: ${input.riderName ?? "Dispatch Rider"}${input.riderPhone ? ` (${input.riderPhone})` : ""}`,
        );
    }
    if (input.estimatedDeliveryNote) {
        lines.push(`ETA: ${input.estimatedDeliveryNote}`);
    }
    if (input.riderFeeKobo && input.riderFeeKobo > 0) {
        lines.push(
            `Delivery fee: *${formatNaira(input.riderFeeKobo)}* (please pay the rider on arrival)`,
        );
    } else if (input.balanceDueKobo > 0) {
        lines.push(
            `Balance due on order: *${formatNaira(input.balanceDueKobo)}*`,
        );
    }

    lines.push("");
    lines.push("Please let us know once it gets to you. Thank you!");
    return lines.join("\n");
}