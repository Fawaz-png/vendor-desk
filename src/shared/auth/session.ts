import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "./auth";
import { db } from "@/db";
import { vendorMembers, vendors } from "@/db/schema";
import { AppError } from "@/shared/lib/errors";

const ACTIVE_VENDOR_COOKIE = "vd_active_vendor";

/**
 * Memoized per-request session lookup.
 * Calling this in both layout.tsx and page.tsx only hits Better Auth / Postgres once.
 */
export const getSession = cache(async () => {
    return auth.api.getSession({
        headers: await headers(),
    });
});

/**
 * Resolves the authenticated user AND their verified active vendor workspace.
 * Never trusts the cookie alone—always verifies active membership in vendor_members.
 */
export const getVendorContext = cache(async () => {
    const session = await getSession();
    if (!session) return null;

    const memberships = await db
        .select({
            role: vendorMembers.role,
            vendor: vendors,
        })
        .from(vendorMembers)
        .innerJoin(vendors, eq(vendorMembers.vendorId, vendors.id))
        .where(
            and(
                eq(vendorMembers.userId, session.user.id),
                eq(vendorMembers.isActive, true),
            ),
        );

    if (memberships.length === 0) {
        return {
            user: session.user,
            session: session.session,
            vendor: null,
            role: null,
            allVendors: [],
        };
    }

    const cookieStore = await cookies();
    const preferredVendorId = cookieStore.get(ACTIVE_VENDOR_COOKIE)?.value;

    const active =
        memberships.find((m) => m.vendor.id === preferredVendorId) ??
        memberships[0];

    return {
        user: session.user,
        session: session.session,
        vendor: active.vendor,
        role: active.role,
        allVendors: memberships.map((m) => ({
            id: m.vendor.id,
            businessName: m.vendor.businessName,
            slug: m.vendor.slug,
            role: m.role,
        })),
    };
});

/**
 * Use inside Server Components (Pages / Layouts).
 * Redirects unauthenticated users to /login and onboard-less users to /onboarding.
 */
export async function requireVendorPage() {
    const ctx = await getVendorContext();
    if (!ctx) redirect("/login");
    if (!ctx.vendor || !ctx.role) redirect("/onboarding");

    return {
        user: ctx.user,
        vendor: ctx.vendor,
        role: ctx.role,
        allVendors: ctx.allVendors,
    };
}

export type VendorRole = "OWNER" | "STAFF" | "ACCOUNTANT";

/**
 * Enforces authentication, active workspace membership, and role permissions in Server Actions.
 * Throws typed AppError instead of redirecting (safe for mutations).
 */
export async function requireVendorAction(allowedRoles?: VendorRole[]) {
    const ctx = await getVendorContext();

    if (!ctx) {
        throw new AppError("UNAUTHORIZED", "Please sign in to continue.");
    }

    if (!ctx.vendor || !ctx.role) {
        throw new AppError(
            "FORBIDDEN",
            "Finish setting up your workspace before performing this action.",
        );
    }

    if (allowedRoles && !allowedRoles.includes(ctx.role)) {
        throw new AppError(
            "FORBIDDEN",
            "You don't have permission to perform this action.",
        );
    }

    return {
        user: ctx.user,
        vendor: ctx.vendor,
        role: ctx.role,
    };
}