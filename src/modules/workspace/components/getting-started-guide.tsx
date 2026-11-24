"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Check, ChevronDown, Compass, X } from "lucide-react";
import {
    getStorefrontSharedKey,
    markStorefrontShared,
} from "../lib/getting-started-progress";

type GettingStartedGuideProps = {
    workspaceId: string;
    productsCount: number;
    ordersCount: number;
    canCreateOrders: boolean;
    onCopyStorefront: () => Promise<boolean>;
};

export function GettingStartedGuide({
    workspaceId,
    productsCount,
    ordersCount,
    canCreateOrders,
    onCopyStorefront,
}: GettingStartedGuideProps) {
    const dismissedKey = `vendordesk:getting-started:${workspaceId}:dismissed`;
    const sharedKey = getStorefrontSharedKey(workspaceId);
    const preferenceSnapshot = useSyncExternalStore(
        (onChange) => {
            window.addEventListener("storage", onChange);
            window.addEventListener("vendordesk-guide-preferences", onChange);
            return () => {
                window.removeEventListener("storage", onChange);
                window.removeEventListener("vendordesk-guide-preferences", onChange);
            };
        },
        () => readPreferences(dismissedKey, sharedKey),
        () => "false:false",
    );
    const [dismissedValue, linkCopiedValue] = preferenceSnapshot.split(":");
    const dismissed = dismissedValue === "true";
    const storefrontLinkCopied = linkCopiedValue === "true";

    const steps = [
        {
            id: "item",
            title: "Add something you sell",
            description: "Add a product, service, or digital item to your list.",
            done: productsCount > 0,
            href: "/products",
            action: "Go to my items",
        },
        {
            id: "order",
            title: canCreateOrders ? "Create your first order" : "Review your orders",
            description: canCreateOrders
                ? "Record a sale or paste a customer chat to get started."
                : "Keep up with order progress and payment status.",
            done: ordersCount > 0,
            href: canCreateOrders ? "/orders?new=1" : "/orders",
            action: canCreateOrders ? "Create an order" : "View orders",
        },
    ];
    const completedCount =
        steps.filter((step) => step.done).length + Number(storefrontLinkCopied);
    const allDone = completedCount === steps.length + 1;

    function updatePreference(key: string, value: boolean) {
        try {
            window.localStorage.setItem(key, String(value));
            window.dispatchEvent(new Event("vendordesk-guide-preferences"));
        } catch (error) {
            console.warn("[getting-started] Could not save guide preference:", error);
        }
    }

    async function shareStorefront() {
        if (!(await onCopyStorefront())) return;
        markStorefrontShared(workspaceId);
    }

    if (dismissed) {
        return (
            <button
                type="button"
                onClick={() => {
                    updatePreference(dismissedKey, false);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-secondary"
            >
                <Compass className="h-4 w-4" />
                Show getting-started guide
            </button>
        );
    }

    return (
        <section
            aria-labelledby="getting-started-title"
            className="editorial-card rounded-2xl border border-border bg-card p-4 sm:p-5"
        >
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <Compass className="h-4 w-4 text-accent-foreground" />
                        A quick, optional guide
                    </p>
                    <h2
                        id="getting-started-title"
                        className="mt-1 text-base font-semibold text-foreground"
                    >
                        {allDone ? "You’re ready to go" : "Get comfortable with VendorDesk"}
                    </h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                        {allDone
                            ? "Your key first steps are done. You can dismiss this guide or come back to it anytime."
                            : "Take these steps at your own pace. You can skip this guide and keep using the app."}
                    </p>
                </div>
                <button
                    type="button"
                    aria-label="Dismiss getting-started guide"
                    onClick={() => {
                        updatePreference(dismissedKey, true);
                    }}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="mt-4 grid gap-2.5 lg:grid-cols-3">
                {steps.map((step, index) => (
                    <article
                        key={step.id}
                        className="rounded-xl border border-border bg-background/70 p-3.5"
                    >
                        <div className="flex items-start gap-3">
                            <span
                                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                                    step.done
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-secondary text-muted-foreground"
                                }`}
                            >
                                {step.done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                                <h3 className="text-sm font-medium text-foreground">
                                    {step.title}
                                </h3>
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                    {step.description}
                                </p>
                                <Link
                                    href={step.href}
                                    className="mt-2 inline-flex min-h-10 items-center text-xs font-semibold text-foreground underline-offset-4 hover:underline"
                                >
                                    {step.done ? "View" : step.action}
                                </Link>
                            </div>
                        </div>
                    </article>
                ))}

                <article className="rounded-xl border border-border bg-background/70 p-3.5">
                    <div className="flex items-start gap-3">
                        <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                                storefrontLinkCopied
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-secondary text-muted-foreground"
                            }`}
                        >
                            {storefrontLinkCopied ? (
                                <Check className="h-3.5 w-3.5" />
                            ) : (
                                3
                            )}
                        </span>
                        <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-medium text-foreground">
                                Copy your storefront link
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                Put it in your bio or send it to customers so they can browse your items.
                            </p>
                            <button
                                type="button"
                                onClick={() => void shareStorefront()}
                                className="mt-2 inline-flex min-h-10 items-center text-xs font-semibold text-foreground underline-offset-4 hover:underline"
                            >
                                {storefrontLinkCopied ? "Copy link again" : "Copy storefront link"}
                            </button>
                        </div>
                    </div>
                </article>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>
                    {completedCount} of 3 steps complete
                </span>
                <button
                    type="button"
                    onClick={() => {
                        updatePreference(dismissedKey, true);
                    }}
                    className="inline-flex min-h-10 items-center gap-1 font-medium hover:text-foreground"
                >
                    Hide for now <ChevronDown className="h-3.5 w-3.5" />
                </button>
            </div>
        </section>
    );
}

function readPreferences(dismissedKey: string, sharedKey: string): string {
    try {
        return [
            window.localStorage.getItem(dismissedKey) === "true",
            window.localStorage.getItem(sharedKey) === "true",
        ].join(":");
    } catch (error) {
        console.warn("[getting-started] Could not read guide preferences:", error);
        return "false:false";
    }
}
