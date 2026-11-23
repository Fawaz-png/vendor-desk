"use server";

import { z } from "zod";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/shared/auth/session";
import { createWorkspaceSchema } from "../../shared/lib/validators";
import { createVendorWorkspace } from "./service";
import { handleActionError } from "@/shared/lib/errors";

export type CreateWorkspaceActionState = {
    error?: string;
    fieldErrors?: Record<string, string[]>;
};

export async function createWorkspaceAction(
    _prevState: CreateWorkspaceActionState,
    formData: FormData,
): Promise<CreateWorkspaceActionState> {
    // 1. Auth check only (the user does not have a vendor workspace yet)
    const session = await getSession();
    if (!session) {
        return { error: "Please sign in to create a workspace." };
    }

    // 2. Validate raw form inputs with Zod (coerce null -> "" so optional fields don't fail)
    let selectedChannels: unknown;
    try {
        selectedChannels = JSON.parse(
            String(formData.get("selectedChannels") ?? "[]"),
        );
    } catch {
        return {
            error: "Please choose valid sales channels.",
            fieldErrors: {
                selectedChannels: ["Select valid sales channels."],
            },
        };
    }

    const raw = {
        businessName: String(formData.get("businessName") ?? ""),
        slug: String(formData.get("slug") ?? ""),
        orderPrefix: String(formData.get("orderPrefix") ?? "ORD"),
        selectedChannels,
        businessCategory: String(formData.get("businessCategory") ?? ""),
        whatsappNumber: String(formData.get("whatsappNumber") ?? ""),
        instagramHandle: String(formData.get("instagramHandle") ?? ""),
        bankName: String(formData.get("bankName") ?? ""),
        accountType: String(formData.get("accountType") ?? "BANK"),
        accountNumber: String(formData.get("accountNumber") ?? ""),
        accountName: String(formData.get("accountName") ?? ""),
        openingBalanceNaira:
            String(formData.get("openingBalanceNaira") ?? "").replace(/,/g, "") ||
            0,
    };

    const parsed = createWorkspaceSchema.safeParse(raw);
    if (!parsed.success) {
        return {
            error: "Please fix the highlighted fields.",
            fieldErrors: z.flattenError(parsed.error).fieldErrors,
        };
    }

    // 3. Execute the atomic 5-table DB transaction
    let vendorId: string;
    try {
        const vendor = await createVendorWorkspace(session.user.id, parsed.data);
        vendorId = vendor.id;
    } catch (err) {
        const handled = handleActionError(err, {
            action: "createWorkspaceAction",
            userId: session.user.id,
        });
        return {
            error: handled.error,
            fieldErrors: handled.fieldErrors,
        };
    }

    // 4. Pin the new workspace in an HttpOnly cookie
    const cookieStore = await cookies();
    cookieStore.set("vd_active_vendor", vendorId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 30, // 30 days
    });

    // 5. Redirect MUST sit outside the try/catch block
    redirect("/dashboard");
}