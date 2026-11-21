import { sql } from "drizzle-orm";
import {
    pgTable,
    uuid,
    text,
    bigint,
    boolean,
    timestamp,
    jsonb,
    unique,
    uniqueIndex,
    index,
    check,
    foreignKey,
    primaryKey,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { vendors, financialAccounts } from "./identity";
import { products } from "./catalog";
import { orders } from "./sales";
import {
    accountingGroupEnum,
    billTypeEnum,
    billStatusEnum,
    ledgerDirectionEnum,
    ledgerEntryTypeEnum,
    paymentMethodEnum,
    budgetTargetTypeEnum,
    budgetPeriodTypeEnum,
    taggableEntityTypeEnum,
    auditEntityTypeEnum,
} from "./enums";

// 14. suppliers
export const suppliers = pgTable(
    "suppliers",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        slug: text("slug").notNull(),
        phone: text("phone"),
        category: text("category"),
        bankDetails: text("bank_details"),
        notes: text("notes"),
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
        unique("suppliers_vendor_id_id_uniq").on(table.vendorId, table.id),
        unique("suppliers_vendor_id_slug_uniq").on(table.vendorId, table.slug),
    ],
);

// 15. spend_categories
export const spendCategories = pgTable(
    "spend_categories",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        slug: text("slug").notNull(),
        accountingGroup: accountingGroupEnum("accounting_group").notNull(),
        isActive: boolean("is_active").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        unique("spend_categories_vendor_id_id_uniq").on(table.vendorId, table.id),
        unique("spend_categories_vendor_id_slug_uniq").on(
            table.vendorId,
            table.slug,
        ),
    ],
);

// 16. bills (Accounts Payable)
export const bills = pgTable(
    "bills",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        supplierId: uuid("supplier_id").notNull(),
        spendCategoryId: uuid("spend_category_id"),
        billType: billTypeEnum("bill_type").notNull(),
        reference: text("reference"),
        title: text("title").notNull(),
        totalKobo: bigint("total_kobo", { mode: "number" }).notNull(),
        amountPaidKobo: bigint("amount_paid_kobo", { mode: "number" })
            .notNull()
            .default(0),
        status: billStatusEnum("status").notNull(),
        incurredAt: timestamp("incurred_at", { withTimezone: true }).notNull(),
        dueDate: timestamp("due_date", { withTimezone: true }),
        note: text("note"),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        unique("bills_vendor_id_id_uniq").on(table.vendorId, table.id),
        foreignKey({
            name: "bills_vendor_supplier_fk",
            columns: [table.vendorId, table.supplierId],
            foreignColumns: [suppliers.vendorId, suppliers.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "bills_vendor_spend_category_fk",
            columns: [table.vendorId, table.spendCategoryId],
            foreignColumns: [spendCategories.vendorId, spendCategories.id],
        }).onDelete("restrict"),
        check("bills_total_positive", sql`${table.totalKobo} > 0`),
        check("bills_amount_paid_non_negative", sql`${table.amountPaidKobo} >= 0`),
        check(
            "bills_amount_paid_lte_total",
            sql`${table.amountPaidKobo} <= ${table.totalKobo}`,
        ),
        index("bills_vendor_status_due_idx").on(
            table.vendorId,
            table.status,
            table.dueDate,
        ),
    ],
);

// 17. ledger_entries (Unified, append-only money ledger)
export const ledgerEntries = pgTable(
    "ledger_entries",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        accountId: uuid("account_id").notNull(),
        direction: ledgerDirectionEnum("direction").notNull(),
        entryType: ledgerEntryTypeEnum("entry_type").notNull(),
        amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
        orderId: uuid("order_id"),
        billId: uuid("bill_id"),
        supplierId: uuid("supplier_id"),
        productId: uuid("product_id"),
        spendCategoryId: uuid("spend_category_id"),
        reversedEntryId: uuid("reversed_entry_id"),
        transferGroupId: uuid("transfer_group_id"),
        paymentMethod: paymentMethodEnum("payment_method"),
        isRecurring: boolean("is_recurring").notNull().default(false),
        reference: text("reference"),
        note: text("note"),
        occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
        actorUserId: text("actor_user_id").references(() => user.id, {
            onDelete: "set null",
        }),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        unique("ledger_entries_vendor_id_id_uniq").on(table.vendorId, table.id),
        foreignKey({
            name: "ledger_entries_vendor_account_fk",
            columns: [table.vendorId, table.accountId],
            foreignColumns: [financialAccounts.vendorId, financialAccounts.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "ledger_entries_vendor_order_fk",
            columns: [table.vendorId, table.orderId],
            foreignColumns: [orders.vendorId, orders.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "ledger_entries_vendor_bill_fk",
            columns: [table.vendorId, table.billId],
            foreignColumns: [bills.vendorId, bills.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "ledger_entries_vendor_supplier_fk",
            columns: [table.vendorId, table.supplierId],
            foreignColumns: [suppliers.vendorId, suppliers.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "ledger_entries_vendor_product_fk",
            columns: [table.vendorId, table.productId],
            foreignColumns: [products.vendorId, products.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "ledger_entries_vendor_spend_category_fk",
            columns: [table.vendorId, table.spendCategoryId],
            foreignColumns: [spendCategories.vendorId, spendCategories.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "ledger_entries_vendor_reversed_fk",
            columns: [table.vendorId, table.reversedEntryId],
            foreignColumns: [table.vendorId, table.id],
        }).onDelete("restrict"),
        uniqueIndex("ledger_entries_reversed_entry_uniq")
            .on(table.reversedEntryId)
            .where(sql`${table.reversedEntryId} IS NOT NULL`),
        check("ledger_entries_amount_positive", sql`${table.amountKobo} > 0`),
        check(
            "ledger_entries_no_self_reversal",
            sql`${table.reversedEntryId} IS NULL OR ${table.reversedEntryId} != ${table.id}`,
        ),
        index("ledger_entries_vendor_occurred_idx").on(
            table.vendorId,
            table.occurredAt,
        ),
        index("ledger_entries_vendor_account_occurred_idx").on(
            table.vendorId,
            table.accountId,
            table.occurredAt,
        ),
        index("ledger_entries_vendor_type_occurred_idx").on(
            table.vendorId,
            table.entryType,
            table.occurredAt,
        ),
        index("ledger_entries_vendor_category_occurred_idx").on(
            table.vendorId,
            table.spendCategoryId,
            table.occurredAt,
        ),
    ],
);

// 18. account_reconciliations
export const accountReconciliations = pgTable(
    "account_reconciliations",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        accountId: uuid("account_id").notNull(),
        computedBalanceKobo: bigint("computed_balance_kobo", {
            mode: "number",
        }).notNull(),
        actualBalanceKobo: bigint("actual_balance_kobo", {
            mode: "number",
        }).notNull(),
        discrepancyKobo: bigint("discrepancy_kobo", { mode: "number" }).notNull(),
        adjustmentEntryId: uuid("adjustment_entry_id"),
        note: text("note"),
        reconciledAt: timestamp("reconciled_at", { withTimezone: true }).notNull(),
        actorUserId: text("actor_user_id").references(() => user.id, {
            onDelete: "set null",
        }),
    },
    (table) => [
        foreignKey({
            name: "reconciliations_vendor_account_fk",
            columns: [table.vendorId, table.accountId],
            foreignColumns: [financialAccounts.vendorId, financialAccounts.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "reconciliations_vendor_adjustment_fk",
            columns: [table.vendorId, table.adjustmentEntryId],
            foreignColumns: [ledgerEntries.vendorId, ledgerEntries.id],
        }).onDelete("restrict"),
        check(
            "reconciliations_discrepancy_math",
            sql`${table.discrepancyKobo} = ${table.actualBalanceKobo} - ${table.computedBalanceKobo}`,
        ),
        index("reconciliations_vendor_account_date_idx").on(
            table.vendorId,
            table.accountId,
            table.reconciledAt,
        ),
    ],
);

// 19. budgets
export const budgets = pgTable(
    "budgets",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        targetType: budgetTargetTypeEnum("target_type").notNull(),
        spendCategoryId: uuid("spend_category_id"),
        periodType: budgetPeriodTypeEnum("period_type").notNull(),
        limitKobo: bigint("limit_kobo", { mode: "number" }).notNull(),
        startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
        endsAt: timestamp("ends_at", { withTimezone: true }),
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
        foreignKey({
            name: "budgets_vendor_spend_category_fk",
            columns: [table.vendorId, table.spendCategoryId],
            foreignColumns: [spendCategories.vendorId, spendCategories.id],
        }).onDelete("restrict"),
        check("budgets_limit_positive", sql`${table.limitKobo} > 0`),
        check(
            "budgets_valid_date_range",
            sql`${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
        ),
    ],
);

// 20. tags
export const tags = pgTable(
    "tags",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        slug: text("slug").notNull(),
        color: text("color"),
    },
    (table) => [
        unique("tags_vendor_id_id_uniq").on(table.vendorId, table.id),
        unique("tags_vendor_id_slug_uniq").on(table.vendorId, table.slug),
    ],
);

// 21. entity_tags (Polymorphic join table for orders, ledger entries, bills, products)
export const entityTags = pgTable(
    "entity_tags",
    {
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        tagId: uuid("tag_id").notNull(),
        entityType: taggableEntityTypeEnum("entity_type").notNull(),
        entityId: uuid("entity_id").notNull(),
    },
    (table) => [
        primaryKey({
            name: "entity_tags_pk",
            columns: [table.tagId, table.entityType, table.entityId],
        }),
        foreignKey({
            name: "entity_tags_vendor_tag_fk",
            columns: [table.vendorId, table.tagId],
            foreignColumns: [tags.vendorId, tags.id],
        }).onDelete("cascade"),
        index("entity_tags_vendor_entity_idx").on(
            table.vendorId,
            table.entityType,
            table.entityId,
        ),
    ],
);

// 22. audit_logs
export const auditLogs = pgTable(
    "audit_logs",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        actorUserId: text("actor_user_id").references(() => user.id, {
            onDelete: "set null",
        }),
        action: text("action").notNull(),
        entityType: auditEntityTypeEnum("entity_type").notNull(),
        entityId: uuid("entity_id").notNull(),
        metadata: jsonb("metadata").$type<Record<string, unknown>>(),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        index("audit_logs_vendor_created_idx").on(table.vendorId, table.createdAt),
    ],
);