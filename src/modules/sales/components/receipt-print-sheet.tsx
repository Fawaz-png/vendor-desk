"use client";

import { formatNaira } from "@/shared/lib/money";
import {
    FULFILLMENT_MODE_LABELS,
    PAYMENT_STATUS_LABELS,
} from "../constants";
import type { getOrderDetail } from "../queries";

export type OrderDetailData = NonNullable<
    Awaited<ReturnType<typeof getOrderDetail>>
>;

export function ReceiptPrintSheet({ detail }: { detail: OrderDetailData }) {
    const { order, customer, vendor, items } = detail;

    const formattedDate = new Intl.DateTimeFormat("en-NG", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Lagos",
    }).format(new Date(order.orderedAt));

    return (
        <div className="hidden print:block print:bg-white print:text-black">
            <div className="mx-auto max-w-xl p-6 font-sans text-sm">
                {/* Header */}
                <div className="flex items-start justify-between border-b border-neutral-300 pb-4">
                    <div>
                        <h1 className="text-xl font-bold tracking-tight">
                            {vendor.businessName}
                        </h1>
                        {vendor.tagline && (
                            <p className="text-xs text-neutral-600">{vendor.tagline}</p>
                        )}
                        {vendor.businessAddress && (
                            <p className="mt-1 text-xs text-neutral-600">
                                {vendor.businessAddress}
                            </p>
                        )}
                        <div className="mt-1 flex flex-wrap gap-3 text-xs text-neutral-600">
                            {vendor.whatsappNumber && (
                                <span>WhatsApp: {vendor.whatsappNumber}</span>
                            )}
                            {vendor.instagramHandle && (
                                <span>IG: @{vendor.instagramHandle}</span>
                            )}
                        </div>
                    </div>

                    <div className="text-right">
                        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                            Receipt
                        </p>
                        <p className="font-mono text-base font-bold">{order.orderCode}</p>
                        <p className="mt-0.5 text-xs text-neutral-600">{formattedDate}</p>
                        <p className="mt-1 inline-block rounded border border-neutral-400 px-2 py-0.5 text-[11px] font-semibold uppercase">
                            {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                        </p>
                    </div>
                </div>

                {/* Customer & Delivery */}
                <div className="grid grid-cols-2 gap-4 border-b border-neutral-200 py-4 text-xs">
                    <div>
                        <p className="font-semibold uppercase text-neutral-500">Billed to</p>
                        <p className="mt-1 text-sm font-semibold">{customer.name}</p>
                        {customer.phone && <p>{customer.phone}</p>}
                        {customer.instagramHandle && <p>@{customer.instagramHandle}</p>}
                    </div>
                    <div>
                        <p className="font-semibold uppercase text-neutral-500">Delivery</p>
                        <p className="mt-1 font-medium">
                            {FULFILLMENT_MODE_LABELS[order.fulfillmentMode]}
                        </p>
                        {order.deliveryZoneName && <p>{order.deliveryZoneName}</p>}
                        {order.deliveryAddress && <p>{order.deliveryAddress}</p>}
                    </div>
                </div>

                {/* Items Table */}
                <table className="w-full border-collapse py-4 text-xs">
                    <thead>
                        <tr className="border-b border-neutral-300 text-left text-neutral-500">
                            <th className="py-2 font-semibold">Item</th>
                            <th className="py-2 text-center font-semibold">Qty</th>
                            <th className="py-2 text-right font-semibold">Unit Price</th>
                            <th className="py-2 text-right font-semibold">Total</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200">
                        {items.map((item) => (
                            <tr key={item.id}>
                                <td className="py-2.5">
                                    <p className="font-medium">{item.itemNameSnapshot}</p>
                                    {item.variantLabelSnapshot &&
                                        item.variantLabelSnapshot !== "Default" && (
                                            <p className="text-[11px] text-neutral-500">
                                                {item.variantLabelSnapshot}
                                            </p>
                                        )}
                                </td>
                                <td className="py-2.5 text-center">
                                    {item.quantity}
                                    {item.unitLabelSnapshot ? ` ${item.unitLabelSnapshot}` : ""}
                                </td>
                                <td className="money py-2.5 text-right">
                                    {formatNaira(item.unitPriceKobo)}
                                </td>
                                <td className="money py-2.5 text-right font-medium">
                                    {formatNaira(item.lineTotalKobo)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                {/* Totals */}
                <div className="mt-4 ml-auto max-w-xs space-y-1.5 border-t border-neutral-300 pt-3 text-xs">
                    <div className="flex justify-between">
                        <span className="text-neutral-600">Subtotal</span>
                        <span className="money">{formatNaira(order.subtotalKobo)}</span>
                    </div>
                    {order.discountKobo > 0 && (
                        <div className="flex justify-between">
                            <span className="text-neutral-600">
                                Discount
                                {order.discountCodeSnapshot
                                    ? ` (${order.discountCodeSnapshot})`
                                    : ""}
                            </span>
                            <span className="money">-{formatNaira(order.discountKobo)}</span>
                        </div>
                    )}
                    {order.deliveryFeeKobo > 0 && (
                        <div className="flex justify-between">
                            <span className="text-neutral-600">Delivery fee</span>
                            <span className="money">{formatNaira(order.deliveryFeeKobo)}</span>
                        </div>
                    )}
                    {order.taxKobo > 0 && (
                        <div className="flex justify-between">
                            <span className="text-neutral-600">Tax</span>
                            <span className="money">{formatNaira(order.taxKobo)}</span>
                        </div>
                    )}
                    <div className="flex justify-between border-t border-neutral-300 pt-2 text-sm font-bold">
                        <span>Total</span>
                        <span className="money">{formatNaira(order.totalKobo)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-neutral-600">Amount paid</span>
                        <span className="money">{formatNaira(order.amountPaidKobo)}</span>
                    </div>
                    {order.amountRefundedKobo > 0 && (
                        <div className="flex justify-between">
                            <span className="text-neutral-600">Refunded</span>
                            <span className="money">
                                {formatNaira(order.amountRefundedKobo)}
                            </span>
                        </div>
                    )}
                    {order.balanceDueKobo > 0 && (
                        <div className="flex justify-between font-bold">
                            <span>Balance due</span>
                            <span className="money">{formatNaira(order.balanceDueKobo)}</span>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="mt-8 border-t border-neutral-200 pt-4 text-center text-xs text-neutral-600">
                    <p>{vendor.receiptFooterNote || "Thank you for your patronage!"}</p>
                </div>
            </div>
        </div>
    );
}