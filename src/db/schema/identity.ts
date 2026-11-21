import { sql } from "drizzle-orm";
import {
    pgTable,
    uuid,
    text,
    integer,
    bigint,
    boolean,
    timestamp,
    jsonb,
    unique,
    uniqueIndex,
    index,
    check,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { vendorMemberRoleEnum, financialAccountTypeEnum } from "./enums";

// 1. vendors
export const vendors = pgTable(
    "vendors",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        createdByUserId: text("created_by_user_id")
            .notNull()
            .references(() => user.id, { onDelete: "restrict" }),
        businessName: text("business_name").notNull(),
        tagline: text("tagline"),
        businessCategory: text("business_category"),
        slug: text("slug").notNull().unique(),
        logoUrl: text("logo_url"),
        businessAddress: text("business_address"),
        currency: text("currency").notNull().default("NGN"),
        timezone: text("timezone").notNull().default("Africa/Lagos"),
        whatsappNumber: text("whatsapp_number"),
        instagramHandle: text("instagram_handle"),
        fulfillmentModes: jsonb("fulfillment_modes")
            .$type<string[]>()
            .notNull()
            .default(["PAY_RIDER_DIRECTLY", "PICKUP"]),
        orderPrefix: text("order_prefix").notNull().default("ORD"),
        nextOrderSeq: integer("next_order_seq").notNull().default(1001),
        receiptFooterNote: text("receipt_footer_note"),
        isStorefrontActive: boolean("is_storefront_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        check("vendors_next_order_seq_positive", sql`${table.nextOrderSeq} > 0`),
    ],
);

// 2. vendor_members
export const vendorMembers = pgTable(
    "vendor_members",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "cascade" }),
        userId: text("user_id")
            .notNull()
            .references(() => user.id, { onDelete: "cascade" }),
        role: vendorMemberRoleEnum("role").notNull(),
        isActive: boolean("is_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        unique("vendor_members_vendor_id_user_id_uniq").on(
            table.vendorId,
            table.userId,
        ),
        index("vendor_members_user_id_idx").on(table.userId),
    ],
);

// 3. financial_accounts
export const financialAccounts = pgTable(
    "financial_accounts",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        type: financialAccountTypeEnum("type").notNull(),
        bankName: text("bank_name"),
        accountNumber: text("account_number"),
        accountName: text("account_name"),
        openingBalanceKobo: bigint("opening_balance_kobo", { mode: "number" })
            .notNull()
            .default(0),
        isDefaultCheckout: boolean("is_default_checkout").notNull().default(false),
        isActive: boolean("is_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        unique("financial_accounts_vendor_id_id_uniq").on(table.vendorId, table.id),
        uniqueIndex("financial_accounts_default_checkout_idx")
            .on(table.vendorId)
            .where(sql`${table.isDefaultCheckout} = true`),
    ],
);

// 4. delivery_zones
export const deliveryZones = pgTable(
    "delivery_zones",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        feeKobo: bigint("fee_kobo", { mode: "number" }),
        isActive: boolean("is_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        check(
            "delivery_zones_fee_kobo_non_negative",
            sql`${table.feeKobo} IS NULL OR ${table.feeKobo} >= 0`,
        ),
    ],
);

// 5. sales_channels
export const salesChannels = pgTable(
    "sales_channels",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        slug: text("slug").notNull(),
        isActive: boolean("is_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        unique("sales_channels_vendor_id_id_uniq").on(table.vendorId, table.id),
        unique("sales_channels_vendor_id_slug_uniq").on(table.vendorId, table.slug),
    ],
);