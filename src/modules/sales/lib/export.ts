import {
    FULFILLMENT_STATUS_LABELS,
    PAYMENT_STATUS_LABELS,
    type FulfillmentStatus,
    type PaymentStatus,
} from "../constants";

export interface ExportableOrderRow {
    orderCode: string;
    orderedAt: Date | string;
    customerName: string;
    customerPhone: string | null;
    salesChannelName: string | null;
    itemCount: number;
    totalKobo: number;
    amountPaidKobo: number;
    balanceDueKobo: number;
    paymentStatus: PaymentStatus;
    fulfillmentStatus: FulfillmentStatus;
    deliveryZoneName: string | null;
}

function escapeCsvCell(value: string | number | null | undefined): string {
    const str = value == null ? "" : String(value);
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function koboToPlainNaira(kobo: number): string {
    return (kobo / 100).toFixed(2);
}

export function buildOrdersCsv(rows: readonly ExportableOrderRow[]): string {
    const headers = [
        "Order Code",
        "Date",
        "Customer",
        "Phone",
        "Channel",
        "Items",
        "Total (NGN)",
        "Paid (NGN)",
        "Balance Due (NGN)",
        "Payment Status",
        "Order Status",
        "Delivery Zone",
    ];

    const lines = [headers.map(escapeCsvCell).join(",")];

    for (const row of rows) {
        const dateStr = new Date(row.orderedAt).toISOString().slice(0, 10);
        lines.push(
            [
                row.orderCode,
                dateStr,
                row.customerName,
                row.customerPhone ?? "",
                row.salesChannelName ?? "",
                row.itemCount,
                koboToPlainNaira(row.totalKobo),
                koboToPlainNaira(row.amountPaidKobo),
                koboToPlainNaira(row.balanceDueKobo),
                PAYMENT_STATUS_LABELS[row.paymentStatus],
                FULFILLMENT_STATUS_LABELS[row.fulfillmentStatus],
                row.deliveryZoneName ?? "",
            ]
                .map(escapeCsvCell)
                .join(","),
        );
    }

    return lines.join("\n");
}

export function downloadOrdersCsv(
    rows: readonly ExportableOrderRow[],
    filename = `vendordesk-orders-${new Date().toISOString().slice(0, 10)}.csv`,
) {
    const csv = buildOrdersCsv(rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}