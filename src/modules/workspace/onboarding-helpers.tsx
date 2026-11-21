"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { vendors } from "@/db/schema";
import { getSession } from "@/shared/auth/session";

/**
 * Checks whether a storefront slug is free in Postgres before the user finishes onboarding.
 */
export async function checkSlugAvailabilityAction(
    rawSlug: string,
): Promise<{ available: boolean; reason?: string }> {
    const session = await getSession();
    if (!session) {
        return { available: false, reason: "Sign in required" };
    }

    const slug = rawSlug.trim().toLowerCase();
    if (slug.length < 3) {
        return { available: false, reason: "At least 3 characters" };
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        return { available: false, reason: "Use letters, numbers & hyphens only" };
    }

    const [existing] = await db
        .select({ id: vendors.id })
        .from(vendors)
        .where(eq(vendors.slug, slug))
        .limit(1);

    return existing
        ? { available: false, reason: "Already taken" }
        : { available: true };
}

export type ResolveAccountResult =
    | { status: "verified"; accountName: string }
    | { status: "manual_required"; message: string }
    | { status: "error"; message: string };

/**
 * Resolves a 10-digit Nigerian NUBAN account name via Paystack if PAYSTACK_SECRET_KEY is configured.
 * Degrades cleanly to manual entry if no API key is set in .env.local.
 */
export async function resolveBankAccountAction(
    bankCode: string,
    accountNumber: string,
): Promise<ResolveAccountResult> {
    const session = await getSession();
    if (!session) {
        return { status: "error", message: "Unauthorized" };
    }

    if (!bankCode || !/^\d{10}$/.test(accountNumber)) {
        return {
            status: "error",
            message: "Enter a valid 10-digit account number.",
        };
    }

    const paystackKey = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackKey) {
        return {
            status: "manual_required",
            message: "Auto-lookup activates once PAYSTACK_SECRET_KEY is added—enter name below.",
        };
    }

    try {
        const url = `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(
            accountNumber,
        )}&bank_code=${encodeURIComponent(bankCode)}`;

        const res = await fetch(url, {
            headers: { Authorization: `Bearer ${paystackKey}` },
            cache: "no-store",
        });

        const data = (await res.json()) as {
            status?: boolean;
            message?: string;
            data?: { account_name?: string };
        };

        if (!res.ok || !data.status || !data.data?.account_name) {
            return {
                status: "error",
                message:
                    data.message ?? "Could not verify account number. Double-check the bank & digits.",
            };
        }

        return {
            status: "verified",
            accountName: data.data.account_name,
        };
    } catch {
        return {
            status: "manual_required",
            message: "Bank lookup unavailable right now—you can enter the name manually.",
        };
    }
}