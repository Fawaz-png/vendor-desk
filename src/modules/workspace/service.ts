import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
    vendors,
    vendorMembers,
    financialAccounts,
    salesChannels,
    spendCategories,
} from "@/db/schema";
import { nairaToKobo } from "@/shared/lib/money";
import type { CreateWorkspaceInput } from "../../shared/lib/validators";

import { AppError, getPgErrorCode } from "@/shared/lib/errors";

const SALES_CHANNELS = [
    { choice: "WhatsApp", name: "WhatsApp", slug: "whatsapp" },
    { choice: "Instagram", name: "Instagram", slug: "instagram" },
    { choice: "TikTok", name: "TikTok", slug: "tiktok" },
    { choice: "Storefront", name: "Storefront Link", slug: "storefront-link" },
    { choice: "Walk-in", name: "Walk-in", slug: "walk-in" },
];

const DEFAULT_SPEND_CATEGORIES: Array<{
    name: string;
    slug: string;
    accountingGroup: "OPEX" | "COGS_PRODUCTION" | "ASSET";
}> = [
        // Operating Expenses (OPEX)
        { name: "Ads & Marketing", slug: "ads-marketing", accountingGroup: "OPEX" },
        { name: "Logistics / Rider", slug: "logistics-rider", accountingGroup: "OPEX" },
        { name: "Packaging", slug: "packaging", accountingGroup: "OPEX" },
        { name: "Utilities & Data", slug: "utilities-data", accountingGroup: "OPEX" },
        { name: "Rent", slug: "rent", accountingGroup: "OPEX" },
        { name: "Bank Charges", slug: "bank-charges", accountingGroup: "OPEX" },
        { name: "Miscellaneous", slug: "miscellaneous", accountingGroup: "OPEX" },
        // Production & Inventory (COGS_PRODUCTION)
        { name: "Raw Materials", slug: "raw-materials", accountingGroup: "COGS_PRODUCTION" },
        { name: "Production Labor", slug: "production-labor", accountingGroup: "COGS_PRODUCTION" },
        { name: "Inventory Restock", slug: "inventory-restock", accountingGroup: "COGS_PRODUCTION" },
        // Assets
        { name: "Equipment & Tools", slug: "equipment-tools", accountingGroup: "ASSET" },
    ];

/**
 * Drizzle wraps Postgres driver errors inside DrizzleQueryError,
 * so the real Postgres error code (e.g. "23505") often sits on err.cause.code.
 */

export async function createVendorWorkspace(
    userId: string,
    input: CreateWorkspaceInput,
) {
    // Fast pre-check for clean UX (the DB UNIQUE constraint handles race conditions)
    const existing = await db
        .select({ id: vendors.id })
        .from(vendors)
        .where(eq(vendors.slug, input.slug))
        .limit(1);

    if (existing.length > 0) {
        throw new AppError("CONFLICT", "That storefront link is already in use.", {
            fieldErrors: {
                slug: ["That storefront link is already taken. Try another one."],
            },
        });
    }

    const hasBankDetails = Boolean(input.bankName && input.accountNumber);

    try {
        return await db.transaction(async (tx) => {
            // 1. Create the vendor workspace
            const [vendor] = await tx
                .insert(vendors)
                .values({
                    createdByUserId: userId,
                    businessName: input.businessName,
                    slug: input.slug,
                    orderPrefix: input.orderPrefix,
                    businessCategory: input.businessCategory || null,
                    whatsappNumber: input.whatsappNumber || null,
                    instagramHandle: input.instagramHandle
                        ? input.instagramHandle.replace(/^@/, "")
                        : null,
                })
                .returning();

            // 2. Assign the creator as OWNER
            await tx.insert(vendorMembers).values({
                vendorId: vendor.id,
                userId,
                role: "OWNER",
            });

            // 3. Seed financial accounts strictly from user choices.
            const selectedChannels = SALES_CHANNELS.filter((channel) =>
                input.selectedChannels?.some(
                    (selectedChannel) => selectedChannel === channel.choice,
                ),
            );
            const acceptsWalkIn = selectedChannels.some(
                (channel) => channel.choice === "Walk-in",
            );
            const accountsToInsert: Array<typeof financialAccounts.$inferInsert> = [];

            if (hasBankDetails) {
                accountsToInsert.push({
                    vendorId: vendor.id,
                    name: `${input.bankName} Main`,
                    type: input.accountType,
                    bankName: input.bankName!,
                    accountNumber: input.accountNumber!,
                    accountName: input.accountName || input.businessName,
                    openingBalanceKobo: nairaToKobo(input.openingBalanceNaira),
                    isDefaultCheckout: true,
                });
            }

            if (acceptsWalkIn) {
                accountsToInsert.push({
                    vendorId: vendor.id,
                    name: "Cash on Hand",
                    type: "CASH",
                    openingBalanceKobo: hasBankDetails
                        ? 0
                        : nairaToKobo(input.openingBalanceNaira),
                    isDefaultCheckout: !hasBankDetails,
                });
            }

            if (accountsToInsert.length > 0) {
                await tx.insert(financialAccounts).values(accountsToInsert);
            }

            // 4. Seed default sales channels
            if (selectedChannels.length > 0) {
                await tx.insert(salesChannels).values(
                    selectedChannels.map((ch) => ({
                    vendorId: vendor.id,
                    name: ch.name,
                    slug: ch.slug,
                    })),
                );
            }

            // 5. Seed default spend categories mapped to accounting groups
            await tx.insert(spendCategories).values(
                DEFAULT_SPEND_CATEGORIES.map((cat) => ({
                    vendorId: vendor.id,
                    name: cat.name,
                    slug: cat.slug,
                    accountingGroup: cat.accountingGroup,
                })),
            );

            return vendor;
        });
    } catch (err) {
        if (getPgErrorCode(err) === "23505") {
            throw new AppError("CONFLICT", "That storefront link is already in use.", {
                fieldErrors: {
                    slug: ["That storefront link is already taken. Try another one."],
                },
            });
        }
        throw err;
    }
}