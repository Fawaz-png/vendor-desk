"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    ArrowLeft,
    Edit3,
    Mail,
    MapPin,
    MessageCircle,
    Phone,
    ShoppingBag,
} from "lucide-react";
import { SlideOverSheet } from "@/modules/products/components/slide-over-sheet";
import { formatNaira } from "@/shared/lib/money";
import { updateCustomerAction } from "../actions";
import type { getCustomerDetail } from "../customer-queries";
import { buildWhatsAppUrl } from "../lib/whatsapp-messages";
import { FulfillmentBadge, PaymentBadge } from "./order-status-badges";

export type CustomerDetailData = NonNullable<
    Awaited<ReturnType<typeof getCustomerDetail>>
>;

type CustomerDetailWorkspaceProps = {
    vendor: {
        businessName: string;
    };
    role: "OWNER" | "STAFF" | "ACCOUNTANT";
    detail: CustomerDetailData;
};

function formatOrderDate(date: Date | string) {
    return new Intl.DateTimeFormat("en-NG", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
    }).format(new Date(date));
}

export function CustomerDetailWorkspace({
    vendor,
    role,
    detail,
}: CustomerDetailWorkspaceProps) {
    const router = useRouter();
    const { customer, stats, orders, defaultCheckoutAccount } = detail;

    const canMutate = role === "OWNER" || role === "STAFF";
    const canViewFinancials = role === "OWNER" || role === "ACCOUNTANT";

    const [editOpen, setEditOpen] = useState(false);
    const [name, setName] = useState(customer.name);
    const [phone, setPhone] = useState(customer.phone ?? "");
    const [instagramHandle, setInstagramHandle] = useState(
        customer.instagramHandle ?? "",
    );
    const [email, setEmail] = useState(customer.email ?? "");
    const [defaultAddress, setDefaultAddress] = useState(
        customer.defaultAddress ?? "",
    );
    const [notes, setNotes] = useState(customer.notes ?? "");
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (!editOpen) return;
        setName(customer.name);
        setPhone(customer.phone ?? "");
        setInstagramHandle(customer.instagramHandle ?? "");
        setEmail(customer.email ?? "");
        setDefaultAddress(customer.defaultAddress ?? "");
        setNotes(customer.notes ?? "");
    }, [editOpen, customer]);

    async function handleSaveCustomer(e: React.FormEvent) {
        e.preventDefault();
        if (isSaving) return;
        if (!name.trim()) {
            toast.error("Customer name is required.");
            return;
        }

        setIsSaving(true);
        const res = await updateCustomerAction({
            customerId: customer.id,
            name: name.trim(),
            phone: phone.trim() || null,
            instagramHandle: instagramHandle.trim() || null,
            email: email.trim() || null,
            defaultAddress: defaultAddress.trim() || null,
            notes: notes.trim() || null,
        });
        setIsSaving(false);

        if (!res.ok) {
            toast.error(res.error);
            return;
        }

        toast.success("Customer profile updated");
        setEditOpen(false);
        router.refresh();
    }

    const reminderMessage = (() => {
        const lines = [
            `Hi ${customer.name},`,
            `Just a quick reminder regarding your outstanding balance of *${formatNaira(stats.outstandingKobo)}* with *${vendor.businessName}*.`,
        ];
        if (defaultCheckoutAccount?.accountNumber) {
            lines.push("");
            lines.push("Payment details:");
            if (defaultCheckoutAccount.bankName) {
                lines.push(`Bank: ${defaultCheckoutAccount.bankName}`);
            }
            lines.push(`Account No: ${defaultCheckoutAccount.accountNumber}`);
            lines.push(`Account Name: ${vendor.businessName}`);
        }
        lines.push("");
        lines.push("Please send a screenshot once done. Thank you!");
        return lines.join("\n");
    })();

    return (
        <div className="space-y-5">
            {/* Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                    <Link
                        href="/customers"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to Customers
                    </Link>
                    <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        {customer.name}
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Customer since {formatOrderDate(customer.createdAt)}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {stats.outstandingKobo > 0 && (
                        <a
                            href={buildWhatsAppUrl(customer.phone, reminderMessage)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100"
                        >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp Reminder
                        </a>
                    )}
                    {canMutate && (
                        <>
                            <button
                                type="button"
                                onClick={() => setEditOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary"
                            >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit Profile
                            </button>
                            <Link
                                href="/orders?new=1"
                                className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-2 text-xs font-semibold text-background hover:opacity-90"
                            >
                                <ShoppingBag className="h-3.5 w-3.5" />
                                New Order
                            </Link>
                        </>
                    )}
                </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs text-muted-foreground">Completed / Active Orders</p>
                    <p className="mt-1 text-xl font-semibold text-foreground">
                        {stats.orderCount}
                    </p>
                </div>

                {canViewFinancials && (
                    <div className="rounded-xl border border-border bg-card p-4">
                        <p className="text-xs text-muted-foreground">Lifetime spend</p>
                        <p className="money mt-1 text-xl font-semibold text-foreground">
                            {formatNaira(stats.lifetimeSpendKobo ?? 0)}
                        </p>
                    </div>
                )}

                <div className="rounded-xl border border-border bg-card p-4">
                    <p className="text-xs text-muted-foreground">Balance owed</p>
                    <p
                        className={`money mt-1 text-xl font-semibold ${stats.outstandingKobo > 0 ? "text-rose-700" : "text-emerald-700"
                            }`}
                    >
                        {formatNaira(stats.outstandingKobo)}
                    </p>
                </div>
            </div>

            {/* Main Layout */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Left: Order History */}
                <section className="rounded-xl border border-border bg-card lg:col-span-2">
                    <div className="border-b border-border px-4 py-3">
                        <h2 className="text-sm font-semibold text-foreground">
                            Order History ({orders.length})
                        </h2>
                    </div>

                    {orders.length === 0 ? (
                        <p className="px-4 py-10 text-center text-xs text-muted-foreground">
                            No orders recorded for this customer yet.
                        </p>
                    ) : (
                        <div className="divide-y divide-border">
                            {orders.map((order) => (
                                <Link
                                    key={order.id}
                                    href={`/orders/${order.id}`}
                                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-mono text-xs font-semibold text-foreground">
                                                {order.orderCode}
                                            </span>
                                            <FulfillmentBadge status={order.fulfillmentStatus} />
                                            <PaymentBadge status={order.paymentStatus} />
                                        </div>
                                        <p className="mt-1 truncate text-xs text-muted-foreground">
                                            {order.itemsPreview || "Order items"}
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                                            {formatOrderDate(order.orderedAt)}
                                            {order.salesChannelName ? ` · ${order.salesChannelName}` : ""}
                                        </p>
                                    </div>

                                    <div className="text-right shrink-0">
                                        <p className="money text-sm font-semibold text-foreground">
                                            {formatNaira(order.totalKobo)}
                                        </p>
                                        {order.balanceDueKobo > 0 && (
                                            <p className="money text-[11px] font-medium text-rose-700">
                                                Owes {formatNaira(order.balanceDueKobo)}
                                            </p>
                                        )}
                                    </div>
                                </Link>
                            ))}
                        </div>
                    )}
                </section>

                {/* Right: Contact & Private Notes */}
                <section className="space-y-4 rounded-xl border border-border bg-card p-4 self-start">
                    <div>
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Contact Details
                        </h2>
                        <div className="mt-2.5 space-y-2 text-xs">
                            {customer.phone ? (
                                <a
                                    href={`tel:${customer.phone}`}
                                    className="flex items-center gap-2 text-foreground hover:underline"
                                >
                                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                                    {customer.phone}
                                </a>
                            ) : (
                                <p className="text-muted-foreground">No phone number saved</p>
                            )}

                            {customer.instagramHandle && (
                                <p className="text-foreground">IG: @{customer.instagramHandle}</p>
                            )}

                            {customer.email && (
                                <p className="flex items-center gap-2 text-foreground">
                                    <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                                    {customer.email}
                                </p>
                            )}

                            {customer.defaultAddress && (
                                <p className="flex items-start gap-2 text-foreground">
                                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                    <span>{customer.defaultAddress}</span>
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="border-t border-border pt-3">
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Private Notes
                        </h2>
                        <p className="mt-1.5 whitespace-pre-wrap text-xs text-foreground">
                            {customer.notes || "No notes yet (e.g. size preference, delivery instructions)."}
                        </p>
                    </div>
                </section>
            </div>

            {/* Edit Customer Sheet */}
            {canMutate && (
                <SlideOverSheet
                    open={editOpen}
                    onClose={() => setEditOpen(false)}
                    title={`Edit ${customer.name}`}
                    subtitle="Keep contact info and preferences up to date"
                    width="md"
                    footer={
                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setEditOpen(false)}
                                disabled={isSaving}
                                className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                form="edit-customer-form"
                                disabled={isSaving}
                                className="rounded-lg bg-foreground px-5 py-2 text-sm font-medium text-background disabled:opacity-50"
                            >
                                {isSaving ? "Saving..." : "Save Changes"}
                            </button>
                        </div>
                    }
                >
                    <form
                        id="edit-customer-form"
                        onSubmit={handleSaveCustomer}
                        className="space-y-3.5"
                    >
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-foreground">Name *</label>
                            <input
                                type="text"
                                required
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-foreground">
                                    WhatsApp / Phone
                                </label>
                                <input
                                    type="tel"
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    placeholder="0803..."
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-medium text-foreground">
                                    Instagram handle
                                </label>
                                <input
                                    type="text"
                                    value={instagramHandle}
                                    onChange={(e) => setInstagramHandle(e.target.value)}
                                    placeholder="ada_styles"
                                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                                />
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-medium text-foreground">Email</label>
                            <input
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="customer@example.com"
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-medium text-foreground">
                                Default delivery address
                            </label>
                            <textarea
                                rows={2}
                                value={defaultAddress}
                                onChange={(e) => setDefaultAddress(e.target.value)}
                                placeholder="Street, area, nearest landmark"
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-medium text-foreground">
                                Private notes
                            </label>
                            <textarea
                                rows={3}
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="e.g. Prefers Berry Red, always asks rider to call at gate"
                                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm"
                            />
                        </div>
                    </form>
                </SlideOverSheet>
            )}
        </div>
    );
}