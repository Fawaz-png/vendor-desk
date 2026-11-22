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
import { vendors } from "./identity";
import { orders } from "./sales";
import { bills, ledgerEntries } from "./finance";
import {
  productTypeEnum,
  productStatusEnum,
  inventoryMovementReasonEnum,
} from "./enums";

// 6. categories
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("categories_vendor_id_id_uniq").on(table.vendorId, table.id),
    unique("categories_vendor_id_slug_uniq").on(table.vendorId, table.slug),
  ],
);

// 7. products
export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id"),
    name: text("name").notNull(),
    description: text("description"),
    type: productTypeEnum("type").notNull(),
    status: productStatusEnum("status").notNull().default("ACTIVE"),
    unit: text("unit"),
    imageUrl: text("image_url"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("products_vendor_id_id_uniq").on(table.vendorId, table.id),
    foreignKey({
      name: "products_vendor_category_fk",
      columns: [table.vendorId, table.categoryId],
      foreignColumns: [categories.vendorId, categories.id],
    }).onDelete("restrict"),
    index("products_vendor_category_status_idx").on(
      table.vendorId,
      table.categoryId,
      table.status,
    ),
  ],
);

// 8. product_variants
export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    productId: uuid("product_id").notNull(),
    label: text("label").notNull(),
    sku: text("sku"),
    isDefault: boolean("is_default").notNull().default(false),
    sellingPriceKobo: bigint("selling_price_kobo", { mode: "number" }).notNull(),
    compareAtPriceKobo: bigint("compare_at_price_kobo", { mode: "number" }),
    costPriceKobo: bigint("cost_price_kobo", { mode: "number" }),
    trackStock: boolean("track_stock").notNull().default(true),
    allowBackorder: boolean("allow_backorder").notNull().default(false),
    stockQuantity: integer("stock_quantity").notNull().default(0),
    reservedQuantity: integer("reserved_quantity").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold"),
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
    unique("product_variants_vendor_id_id_uniq").on(table.vendorId, table.id),
    foreignKey({
      name: "product_variants_vendor_product_fk",
      columns: [table.vendorId, table.productId],
      foreignColumns: [products.vendorId, products.id],
    }).onDelete("restrict"),
    uniqueIndex("product_variants_vendor_sku_uniq")
      .on(table.vendorId, table.sku)
      .where(sql`${table.sku} IS NOT NULL`),
    uniqueIndex("product_variants_product_default_uniq")
      .on(table.productId)
      .where(sql`${table.isDefault} = true`),
    check(
      "product_variants_selling_price_non_negative",
      sql`${table.sellingPriceKobo} >= 0`,
    ),
    check(
      "product_variants_compare_at_price_non_negative",
      sql`${table.compareAtPriceKobo} IS NULL OR ${table.compareAtPriceKobo} >= 0`,
    ),
    check(
      "product_variants_cost_price_non_negative",
      sql`${table.costPriceKobo} IS NULL OR ${table.costPriceKobo} >= 0`,
    ),
    check(
      "product_variants_reserved_qty_non_negative",
      sql`${table.reservedQuantity} >= 0`,
    ),
    check(
      "product_variants_low_stock_non_negative",
      sql`${table.lowStockThreshold} IS NULL OR ${table.lowStockThreshold} >= 0`,
    ),
  ],
);

// 8b. product_price_tiers (Optional bulk / pack pricing against the same stock pool)
export const productPriceTiers = pgTable(
  "product_price_tiers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id").notNull(),
    minQty: integer("min_qty").notNull(),
    unitPriceKobo: bigint("unit_price_kobo", { mode: "number" }).notNull(),
    label: text("label"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "product_price_tiers_vendor_variant_fk",
      columns: [table.vendorId, table.variantId],
      foreignColumns: [productVariants.vendorId, productVariants.id],
    }).onDelete("cascade"),
    unique("product_price_tiers_variant_min_qty_uniq").on(
      table.variantId,
      table.minQty,
    ),
    check("product_price_tiers_min_qty_gte_two", sql`${table.minQty} >= 2`),
    check(
      "product_price_tiers_unit_price_non_negative",
      sql`${table.unitPriceKobo} >= 0`,
    ),
  ],
);

// 9. inventory_movements
export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id").notNull(),
    orderId: uuid("order_id"),
    ledgerEntryId: uuid("ledger_entry_id"),
    billId: uuid("bill_id"),
    reversedMovementId: uuid("reversed_movement_id"),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    changeQty: integer("change_qty").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    unitCostKobo: bigint("unit_cost_kobo", { mode: "number" }),
    reason: inventoryMovementReasonEnum("reason").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("inventory_movements_vendor_id_id_uniq").on(
      table.vendorId,
      table.id,
    ),
    foreignKey({
      name: "inventory_movements_vendor_variant_fk",
      columns: [table.vendorId, table.variantId],
      foreignColumns: [productVariants.vendorId, productVariants.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_movements_vendor_order_fk",
      columns: [table.vendorId, table.orderId],
      foreignColumns: [orders.vendorId, orders.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_movements_vendor_ledger_fk",
      columns: [table.vendorId, table.ledgerEntryId],
      foreignColumns: [ledgerEntries.vendorId, ledgerEntries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_movements_vendor_bill_fk",
      columns: [table.vendorId, table.billId],
      foreignColumns: [bills.vendorId, bills.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "inventory_movements_vendor_reversed_fk",
      columns: [table.vendorId, table.reversedMovementId],
      foreignColumns: [table.vendorId, table.id],
    }).onDelete("restrict"),
    uniqueIndex("inventory_movements_reversed_movement_uniq")
      .on(table.reversedMovementId)
      .where(sql`${table.reversedMovementId} IS NOT NULL`),
    check(
      "inventory_movements_change_qty_non_zero",
      sql`${table.changeQty} != 0`,
    ),
    check(
      "inventory_movements_unit_cost_non_negative",
      sql`${table.unitCostKobo} IS NULL OR ${table.unitCostKobo} >= 0`,
    ),
    check(
      "inventory_movements_no_self_reversal",
      sql`${table.reversedMovementId} IS NULL OR ${table.reversedMovementId} != ${table.id}`,
    ),
    index("inventory_movements_vendor_variant_created_idx").on(
      table.vendorId,
      table.variantId,
      table.createdAt,
    ),
  ],
);