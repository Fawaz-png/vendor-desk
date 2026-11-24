import { sql } from "drizzle-orm";
import {
    pgTable,
    uuid,
    text,
    integer,
    bigint,
    boolean,
    timestamp,
    unique,
    uniqueIndex,
    index,
    check,
    foreignKey,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { vendors, salesChannels } from "./identity";
import { productVariants } from "./catalog";
import {
    discountTypeEnum,
    captureMethodEnum,
    fulfillmentModeEnum,
    paymentStatusEnum,
    fulfillmentStatusEnum,
    orderStockStateEnum,
} from "./enums";

// 10. customers
export const customers = pgTable(
    "customers",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        phone: text("phone"),
        instagramHandle: text("instagram_handle"),
        email: text("email"),
        defaultAddress: text("default_address"),
        notes: text("notes"),
        deletedAt: timestamp("deleted_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        unique("customers_vendor_id_id_uniq").on(table.vendorId, table.id),
        uniqueIndex("customers_vendor_phone_active_uniq")
            .on(table.vendorId, table.phone)
            .where(sql`${table.phone} IS NOT NULL AND ${table.deletedAt} IS NULL`),
        uniqueIndex("customers_vendor_instagram_active_uniq")
            .on(table.vendorId, table.instagramHandle)
            .where(
                sql`${table.instagramHandle} IS NOT NULL AND ${table.deletedAt} IS NULL`,
            ),
        check(
            "customers_phone_not_blank",
            sql`${table.phone} IS NULL OR btrim(${table.phone}) <> ''`,
        ),
        check(
            "customers_instagram_not_blank",
            sql`${table.instagramHandle} IS NULL OR btrim(${table.instagramHandle}) <> ''`,
        ),
        index("customers_vendor_name_idx").on(table.vendorId, table.name),
    ],
);

// 11. discounts
export const discounts = pgTable(
    "discounts",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        name: text("name").notNull(),
        code: text("code"),
        type: discountTypeEnum("type").notNull(),
        value: bigint("value", { mode: "number" }).notNull(),
        minOrderKobo: bigint("min_order_kobo", { mode: "number" })
            .notNull()
            .default(0),
        maxUses: integer("max_uses"),
        usedCount: integer("used_count").notNull().default(0),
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
        unique("discounts_vendor_id_id_uniq").on(table.vendorId, table.id),
        uniqueIndex("discounts_vendor_code_uniq")
            .on(table.vendorId, table.code)
            .where(sql`${table.code} IS NOT NULL`),
        check("discounts_value_positive", sql`${table.value} > 0`),
        check(
            "discounts_percentage_max_100",
            sql`${table.type} != 'PERCENTAGE' OR ${table.value} <= 100`,
        ),
        check(
            "discounts_min_order_non_negative",
            sql`${table.minOrderKobo} >= 0`,
        ),
        check(
            "discounts_max_uses_positive",
            sql`${table.maxUses} IS NULL OR ${table.maxUses} > 0`,
        ),
        check("discounts_used_count_non_negative", sql`${table.usedCount} >= 0`),
        check(
            "discounts_used_lte_max",
            sql`${table.maxUses} IS NULL OR ${table.usedCount} <= ${table.maxUses}`,
        ),
        check(
            "discounts_valid_date_range",
            sql`${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
        ),
    ],
);

// 12. orders
export const orders = pgTable(
    "orders",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        customerId: uuid("customer_id").notNull(),
        salesChannelId: uuid("sales_channel_id"),
        discountId: uuid("discount_id"),
        createdByUserId: text("created_by_user_id").references(() => user.id, {
            onDelete: "set null",
        }),
        discountCodeSnapshot: text("discount_code_snapshot"),
        orderCode: text("order_code").notNull(),
        captureMethod: captureMethodEnum("capture_method").notNull(),
        fulfillmentMode: fulfillmentModeEnum("fulfillment_mode").notNull(),
        paymentStatus: paymentStatusEnum("payment_status").notNull(),
        fulfillmentStatus: fulfillmentStatusEnum("fulfillment_status").notNull(),
        stockState: orderStockStateEnum("stock_state").notNull().default("NONE"),
        subtotalKobo: bigint("subtotal_kobo", { mode: "number" })
            .notNull()
            .default(0),
        discountKobo: bigint("discount_kobo", { mode: "number" })
            .notNull()
            .default(0),
        taxKobo: bigint("tax_kobo", { mode: "number" }).notNull().default(0),
        deliveryFeeKobo: bigint("delivery_fee_kobo", { mode: "number" })
            .notNull()
            .default(0),
        totalKobo: bigint("total_kobo", { mode: "number" }).notNull().default(0),
        amountPaidKobo: bigint("amount_paid_kobo", { mode: "number" })
            .notNull()
            .default(0),
        amountRefundedKobo: bigint("amount_refunded_kobo", { mode: "number" })
            .notNull()
            .default(0),
        deliveryZoneName: text("delivery_zone_name"),
        deliveryAddress: text("delivery_address"),
        notes: text("notes"),
        orderedAt: timestamp("ordered_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        paymentDueDate: timestamp("payment_due_date", { withTimezone: true }),
        cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
        cancelReason: text("cancel_reason"),
        trackingToken: text("tracking_token")
            .notNull()
            .default(sql`replace(gen_random_uuid()::text, '-', '')`),
        riderName: text("rider_name"),
        riderPhone: text("rider_phone"),
        riderFeeKobo: bigint("rider_fee_kobo", { mode: "number" }),
        estimatedDeliveryNote: text("estimated_delivery_note"),
        reservationExpiresAt: timestamp("reservation_expires_at", {
            withTimezone: true,
        }),
        paymentClaimedAt: timestamp("payment_claimed_at", {
            withTimezone: true,
        }),
        paymentClaimedSenderName: text("payment_claimed_sender_name"),
        paymentClaimedBank: text("payment_claimed_bank"),
        paymentProofUrl: text("payment_proof_url"),
        customerConfirmedDeliveryAt: timestamp(
            "customer_confirmed_delivery_at",
            { withTimezone: true },
        ),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
    },
    (table) => [
        unique("orders_vendor_id_id_uniq").on(table.vendorId, table.id),
        unique("orders_vendor_order_code_uniq").on(table.vendorId, table.orderCode),
        foreignKey({
            name: "orders_vendor_customer_fk",
            columns: [table.vendorId, table.customerId],
            foreignColumns: [customers.vendorId, customers.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "orders_vendor_sales_channel_fk",
            columns: [table.vendorId, table.salesChannelId],
            foreignColumns: [salesChannels.vendorId, salesChannels.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "orders_vendor_discount_fk",
            columns: [table.vendorId, table.discountId],
            foreignColumns: [discounts.vendorId, discounts.id],
        }).onDelete("restrict"),
        check("orders_subtotal_non_negative", sql`${table.subtotalKobo} >= 0`),
        check("orders_discount_non_negative", sql`${table.discountKobo} >= 0`),
        check(
            "orders_discount_lte_subtotal",
            sql`${table.discountKobo} <= ${table.subtotalKobo}`,
        ),
        check("orders_tax_non_negative", sql`${table.taxKobo} >= 0`),
        check(
            "orders_delivery_fee_non_negative",
            sql`${table.deliveryFeeKobo} >= 0`,
        ),
        check("orders_total_non_negative", sql`${table.totalKobo} >= 0`),
        check(
            "orders_total_math",
            sql`${table.totalKobo} = ${table.subtotalKobo} - ${table.discountKobo} + ${table.taxKobo} + ${table.deliveryFeeKobo}`,
        ),
        check(
            "orders_amount_paid_non_negative",
            sql`${table.amountPaidKobo} >= 0`,
        ),
        check(
            "orders_paid_lte_total",
            sql`${table.amountPaidKobo} <= ${table.totalKobo}`,
        ),
        check(
            "orders_amount_refunded_non_negative",
            sql`${table.amountRefundedKobo} >= 0`,
        ),
        check(
            "orders_refund_lte_paid",
            sql`${table.amountRefundedKobo} <= ${table.amountPaidKobo}`,
        ),
        index("orders_vendor_ordered_at_idx").on(table.vendorId, table.orderedAt),
        index("orders_vendor_created_idx").on(table.vendorId, table.createdAt),
        index("orders_vendor_payment_status_idx").on(
            table.vendorId,
            table.paymentStatus,
        ),
        index("orders_vendor_fulfillment_status_idx").on(
            table.vendorId,
            table.fulfillmentStatus,
        ),
        index("orders_vendor_customer_idx").on(table.vendorId, table.customerId),
        uniqueIndex("orders_tracking_token_uniq").on(table.trackingToken),
        check(
            "orders_rider_fee_non_negative",
            sql`${table.riderFeeKobo} IS NULL OR ${table.riderFeeKobo} >= 0`,
        ),
        index("orders_vendor_reservation_expires_idx")
            .on(table.vendorId, table.reservationExpiresAt)
            .where(
                sql`${table.reservationExpiresAt} IS NOT NULL AND ${table.stockState} = 'RESERVED'`,
            ),
    ],
);

// 13. order_items
export const orderItems = pgTable(
    "order_items",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "restrict" }),
        orderId: uuid("order_id").notNull(),
        variantId: uuid("variant_id"),
        itemNameSnapshot: text("item_name_snapshot").notNull(),
        variantLabelSnapshot: text("variant_label_snapshot"),
        unitLabelSnapshot: text("unit_label_snapshot"),
        quantity: integer("quantity").notNull(),
        unitPriceKobo: bigint("unit_price_kobo", { mode: "number" })
            .notNull()
            .default(0),
        unitCostKobo: bigint("unit_cost_kobo", { mode: "number" }),
        discountKobo: bigint("discount_kobo", { mode: "number" })
            .notNull()
            .default(0),
        lineTotalKobo: bigint("line_total_kobo", { mode: "number" })
            .notNull()
            .default(0),
    },
    (table) => [
        foreignKey({
            name: "order_items_vendor_order_fk",
            columns: [table.vendorId, table.orderId],
            foreignColumns: [orders.vendorId, orders.id],
        }).onDelete("restrict"),
        foreignKey({
            name: "order_items_vendor_variant_fk",
            columns: [table.vendorId, table.variantId],
            foreignColumns: [productVariants.vendorId, productVariants.id],
        }).onDelete("restrict"),
        check("order_items_quantity_positive", sql`${table.quantity} > 0`),
        check(
            "order_items_unit_price_non_negative",
            sql`${table.unitPriceKobo} >= 0`,
        ),
        check(
            "order_items_unit_cost_non_negative",
            sql`${table.unitCostKobo} IS NULL OR ${table.unitCostKobo} >= 0`,
        ),
        check(
            "order_items_discount_non_negative",
            sql`${table.discountKobo} >= 0`,
        ),
        check(
            "order_items_line_total_non_negative",
            sql`${table.lineTotalKobo} >= 0`,
        ),
        check(
            "order_items_line_total_math",
            sql`${table.lineTotalKobo} = (${table.quantity} * ${table.unitPriceKobo}) - ${table.discountKobo}`,
        ),
        index("order_items_vendor_order_idx").on(table.vendorId, table.orderId),
    ],
);