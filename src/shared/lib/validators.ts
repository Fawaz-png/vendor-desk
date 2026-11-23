import { z } from "zod";
import { isReservedSlug } from "@/shared/lib/slugify";
import { MAX_SAFE_KOBO } from "@/shared/lib/numeric-validators";

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createWorkspaceSchema = z.object({
    businessName: z
        .string()
        .trim()
        .min(2, "Business name must be at least 2 characters.")
        .max(100, "Business name is too long."),
    slug: z
        .string()
        .trim()
        .toLowerCase()
        .min(3, "Storefront link must be at least 3 characters.")
        .max(50, "Storefront link is too long.")
        .regex(
            SLUG_REGEX,
            "Only lowercase letters, numbers, and single hyphens are allowed.",
        )
        .refine((val) => !isReservedSlug(val), {
            message: "This link is reserved. Please choose another one.",
        }),
    orderPrefix: z.string().trim().min(1).max(10).toUpperCase().default("ORD"),
    selectedChannels: z
        .array(z.enum(["WhatsApp", "Instagram", "TikTok", "Walk-in", "Storefront"]))
        .max(5)
        .default([])
        .refine((channels) => new Set(channels).size === channels.length, {
            message: "Choose each sales channel only once.",
        }),
    accountType: z.enum(["BANK", "MOBILE_MONEY"]).default("BANK"),
    businessCategory: z.string().trim().max(60).optional().or(z.literal("")),
    whatsappNumber: z.string().trim().max(25).optional().or(z.literal("")),
    instagramHandle: z.string().trim().max(50).optional().or(z.literal("")),

    // Optional primary bank/mobile money account setup during onboarding
    bankName: z.string().trim().max(60).optional().or(z.literal("")),
    accountNumber: z.string().trim().max(20).optional().or(z.literal("")),
    accountName: z.string().trim().max(100).optional().or(z.literal("")),
    openingBalanceNaira: z.coerce
        .number()
        .min(0, "Opening balance cannot be negative.")
        .max(MAX_SAFE_KOBO / 100, "Opening balance is above the supported maximum.")
        .refine(
            (value) => Number.isSafeInteger(Math.round(value * 100)),
            "Enter an opening balance within the supported range.",
        )
        .default(0),
}).superRefine((data, ctx) => {
    const hasBank = Boolean(data.bankName?.trim());
    const hasAcct = Boolean(data.accountNumber?.trim());

    if (hasBank && !hasAcct) {
        ctx.addIssue({
            code: "custom",
            path: ["accountNumber"],
            message: "Enter the 10-digit account number for the selected bank.",
        });
    }
    if (hasAcct && !hasBank) {
        ctx.addIssue({
            code: "custom",
            path: ["bankName"],
            message: "Select the bank for this account number.",
        });
    }
    if (hasAcct && !/^\d{10}$/.test(data.accountNumber!.trim())) {
        ctx.addIssue({
            code: "custom",
            path: ["accountNumber"],
            message: "Nigerian account numbers must be exactly 10 digits.",
        });
    }
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;