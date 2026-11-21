CREATE TYPE "public"."accounting_group" AS ENUM('COGS_PRODUCTION', 'OPEX', 'ASSET');--> statement-breakpoint
CREATE TYPE "public"."audit_entity_type" AS ENUM('ORDER', 'PRODUCT', 'VARIANT', 'LEDGER_ENTRY', 'BILL', 'ACCOUNT', 'DISCOUNT', 'SETTINGS');--> statement-breakpoint
CREATE TYPE "public"."bill_status" AS ENUM('UNPAID', 'PART_PAID', 'PAID', 'OVERDUE', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."bill_type" AS ENUM('OPERATING_EXPENSE', 'PRODUCTION_COST', 'INVENTORY_RESTOCK');--> statement-breakpoint
CREATE TYPE "public"."budget_period_type" AS ENUM('WEEKLY', 'MONTHLY', 'QUARTERLY');--> statement-breakpoint
CREATE TYPE "public"."budget_target_type" AS ENUM('SPEND_CAP', 'REVENUE_TARGET', 'PROFIT_TARGET');--> statement-breakpoint
CREATE TYPE "public"."capture_method" AS ENUM('STOREFRONT', 'MANUAL', 'AI_PASTE');--> statement-breakpoint
CREATE TYPE "public"."discount_type" AS ENUM('PERCENTAGE', 'FIXED_AMOUNT');--> statement-breakpoint
CREATE TYPE "public"."financial_account_type" AS ENUM('BANK', 'MOBILE_MONEY', 'CASH', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."fulfillment_mode" AS ENUM('FIXED_ZONE', 'PAY_RIDER_DIRECTLY', 'DYNAMIC_QUOTE', 'PICKUP', 'DIGITAL_OR_SERVICE');--> statement-breakpoint
CREATE TYPE "public"."fulfillment_status" AS ENUM('UNFULFILLED', 'DISPATCHED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."inventory_movement_reason" AS ENUM('SALE', 'RESTOCK', 'PRODUCTION_BATCH', 'ORDER_CANCELLED', 'RETURN', 'MANUAL_ADJUSTMENT', 'DAMAGE');--> statement-breakpoint
CREATE TYPE "public"."ledger_direction" AS ENUM('IN', 'OUT');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_type" AS ENUM('ORDER_PAYMENT', 'ORDER_REFUND', 'OPERATING_EXPENSE', 'PRODUCTION_COST', 'INVENTORY_RESTOCK', 'RIDER_PAYOUT', 'BILL_PAYMENT', 'BANK_FEE', 'OWNER_DRAWING', 'OWNER_CAPITAL', 'ACCOUNT_TRANSFER', 'BALANCE_ADJUSTMENT');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('BANK_TRANSFER', 'CASH', 'POS', 'PAYSTACK', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('UNPAID', 'PART_PAID', 'PAID', 'PART_REFUNDED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."product_type" AS ENUM('PRODUCT', 'SERVICE');--> statement-breakpoint
CREATE TYPE "public"."taggable_entity_type" AS ENUM('ORDER', 'LEDGER_ENTRY', 'BILL', 'PRODUCT');--> statement-breakpoint
CREATE TYPE "public"."vendor_member_role" AS ENUM('OWNER', 'STAFF', 'ACCOUNTANT');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"fee_kobo" bigint,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_zones_fee_kobo_non_negative" CHECK ("delivery_zones"."fee_kobo" IS NULL OR "delivery_zones"."fee_kobo" >= 0)
);
--> statement-breakpoint
CREATE TABLE "financial_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" "financial_account_type" NOT NULL,
	"bank_name" text,
	"account_number" text,
	"account_name" text,
	"opening_balance_kobo" bigint DEFAULT 0 NOT NULL,
	"is_default_checkout" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "financial_accounts_vendor_id_id_uniq" UNIQUE("vendor_id","id")
);
--> statement-breakpoint
CREATE TABLE "sales_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_channels_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "sales_channels_vendor_id_slug_uniq" UNIQUE("vendor_id","slug")
);
--> statement-breakpoint
CREATE TABLE "vendor_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" "vendor_member_role" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_members_vendor_id_user_id_uniq" UNIQUE("vendor_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by_user_id" text NOT NULL,
	"business_name" text NOT NULL,
	"tagline" text,
	"business_category" text,
	"slug" text NOT NULL,
	"logo_url" text,
	"business_address" text,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"timezone" text DEFAULT 'Africa/Lagos' NOT NULL,
	"whatsapp_number" text,
	"instagram_handle" text,
	"fulfillment_modes" jsonb DEFAULT '["PAY_RIDER_DIRECTLY","PICKUP"]'::jsonb NOT NULL,
	"order_prefix" text DEFAULT 'ORD' NOT NULL,
	"next_order_seq" integer DEFAULT 1001 NOT NULL,
	"receipt_footer_note" text,
	"is_storefront_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_slug_unique" UNIQUE("slug"),
	CONSTRAINT "vendors_next_order_seq_positive" CHECK ("vendors"."next_order_seq" > 0)
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "categories_vendor_id_slug_uniq" UNIQUE("vendor_id","slug")
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"order_id" uuid,
	"ledger_entry_id" uuid,
	"actor_user_id" text,
	"change_qty" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"unit_cost_kobo" bigint,
	"reason" "inventory_movement_reason" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_change_qty_non_zero" CHECK ("inventory_movements"."change_qty" != 0),
	CONSTRAINT "inventory_movements_unit_cost_non_negative" CHECK ("inventory_movements"."unit_cost_kobo" IS NULL OR "inventory_movements"."unit_cost_kobo" >= 0)
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"label" text NOT NULL,
	"sku" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"selling_price_kobo" bigint NOT NULL,
	"cost_price_kobo" bigint DEFAULT 0 NOT NULL,
	"track_stock" boolean DEFAULT true NOT NULL,
	"stock_quantity" integer DEFAULT 0 NOT NULL,
	"low_stock_threshold" integer DEFAULT 5 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variants_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "product_variants_selling_price_non_negative" CHECK ("product_variants"."selling_price_kobo" >= 0),
	CONSTRAINT "product_variants_cost_price_non_negative" CHECK ("product_variants"."cost_price_kobo" >= 0),
	CONSTRAINT "product_variants_low_stock_non_negative" CHECK ("product_variants"."low_stock_threshold" >= 0)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"category_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"type" "product_type" NOT NULL,
	"image_url" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_vendor_id_id_uniq" UNIQUE("vendor_id","id")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"instagram_handle" text,
	"email" text,
	"default_address" text,
	"notes" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_vendor_id_id_uniq" UNIQUE("vendor_id","id")
);
--> statement-breakpoint
CREATE TABLE "discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"type" "discount_type" NOT NULL,
	"value" bigint NOT NULL,
	"min_order_kobo" bigint DEFAULT 0 NOT NULL,
	"max_uses" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discounts_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "discounts_value_positive" CHECK ("discounts"."value" > 0),
	CONSTRAINT "discounts_percentage_max_100" CHECK ("discounts"."type" != 'PERCENTAGE' OR "discounts"."value" <= 100),
	CONSTRAINT "discounts_min_order_non_negative" CHECK ("discounts"."min_order_kobo" >= 0),
	CONSTRAINT "discounts_max_uses_positive" CHECK ("discounts"."max_uses" IS NULL OR "discounts"."max_uses" > 0),
	CONSTRAINT "discounts_used_count_non_negative" CHECK ("discounts"."used_count" >= 0),
	CONSTRAINT "discounts_valid_date_range" CHECK ("discounts"."ends_at" IS NULL OR "discounts"."ends_at" > "discounts"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"variant_id" uuid,
	"item_name_snapshot" text NOT NULL,
	"variant_label_snapshot" text,
	"quantity" integer NOT NULL,
	"unit_price_kobo" bigint DEFAULT 0 NOT NULL,
	"unit_cost_kobo" bigint DEFAULT 0 NOT NULL,
	"discount_kobo" bigint DEFAULT 0 NOT NULL,
	"line_total_kobo" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_unit_price_non_negative" CHECK ("order_items"."unit_price_kobo" >= 0),
	CONSTRAINT "order_items_unit_cost_non_negative" CHECK ("order_items"."unit_cost_kobo" >= 0),
	CONSTRAINT "order_items_discount_non_negative" CHECK ("order_items"."discount_kobo" >= 0),
	CONSTRAINT "order_items_line_total_non_negative" CHECK ("order_items"."line_total_kobo" >= 0),
	CONSTRAINT "order_items_line_total_math" CHECK ("order_items"."line_total_kobo" = ("order_items"."quantity" * "order_items"."unit_price_kobo") - "order_items"."discount_kobo")
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"sales_channel_id" uuid,
	"discount_id" uuid,
	"discount_code_snapshot" text,
	"order_code" text NOT NULL,
	"capture_method" "capture_method" NOT NULL,
	"fulfillment_mode" "fulfillment_mode" NOT NULL,
	"payment_status" "payment_status" NOT NULL,
	"fulfillment_status" "fulfillment_status" NOT NULL,
	"stock_deducted" boolean DEFAULT false NOT NULL,
	"subtotal_kobo" bigint DEFAULT 0 NOT NULL,
	"discount_kobo" bigint DEFAULT 0 NOT NULL,
	"tax_kobo" bigint DEFAULT 0 NOT NULL,
	"delivery_fee_kobo" bigint DEFAULT 0 NOT NULL,
	"total_kobo" bigint DEFAULT 0 NOT NULL,
	"amount_paid_kobo" bigint DEFAULT 0 NOT NULL,
	"amount_refunded_kobo" bigint DEFAULT 0 NOT NULL,
	"delivery_zone_name" text,
	"delivery_address" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "orders_vendor_order_code_uniq" UNIQUE("vendor_id","order_code"),
	CONSTRAINT "orders_subtotal_non_negative" CHECK ("orders"."subtotal_kobo" >= 0),
	CONSTRAINT "orders_discount_non_negative" CHECK ("orders"."discount_kobo" >= 0),
	CONSTRAINT "orders_tax_non_negative" CHECK ("orders"."tax_kobo" >= 0),
	CONSTRAINT "orders_delivery_fee_non_negative" CHECK ("orders"."delivery_fee_kobo" >= 0),
	CONSTRAINT "orders_total_non_negative" CHECK ("orders"."total_kobo" >= 0),
	CONSTRAINT "orders_amount_paid_non_negative" CHECK ("orders"."amount_paid_kobo" >= 0),
	CONSTRAINT "orders_amount_refunded_non_negative" CHECK ("orders"."amount_refunded_kobo" >= 0),
	CONSTRAINT "orders_refund_lte_paid" CHECK ("orders"."amount_refunded_kobo" <= "orders"."amount_paid_kobo")
);
--> statement-breakpoint
CREATE TABLE "account_reconciliations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"computed_balance_kobo" bigint NOT NULL,
	"actual_balance_kobo" bigint NOT NULL,
	"discrepancy_kobo" bigint NOT NULL,
	"adjustment_entry_id" uuid,
	"note" text,
	"reconciled_at" timestamp with time zone NOT NULL,
	"actor_user_id" text,
	CONSTRAINT "reconciliations_discrepancy_math" CHECK ("account_reconciliations"."discrepancy_kobo" = "account_reconciliations"."actual_balance_kobo" - "account_reconciliations"."computed_balance_kobo")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"entity_type" "audit_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"spend_category_id" uuid,
	"bill_type" "bill_type" NOT NULL,
	"reference" text,
	"title" text NOT NULL,
	"total_kobo" bigint NOT NULL,
	"amount_paid_kobo" bigint DEFAULT 0 NOT NULL,
	"status" "bill_status" NOT NULL,
	"incurred_at" timestamp with time zone NOT NULL,
	"due_date" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bills_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "bills_total_positive" CHECK ("bills"."total_kobo" > 0),
	CONSTRAINT "bills_amount_paid_non_negative" CHECK ("bills"."amount_paid_kobo" >= 0),
	CONSTRAINT "bills_amount_paid_lte_total" CHECK ("bills"."amount_paid_kobo" <= "bills"."total_kobo")
);
--> statement-breakpoint
CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"target_type" "budget_target_type" NOT NULL,
	"spend_category_id" uuid,
	"period_type" "budget_period_type" NOT NULL,
	"limit_kobo" bigint NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_limit_positive" CHECK ("budgets"."limit_kobo" > 0),
	CONSTRAINT "budgets_valid_date_range" CHECK ("budgets"."ends_at" IS NULL OR "budgets"."ends_at" > "budgets"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "entity_tags" (
	"vendor_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"entity_type" "taggable_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	CONSTRAINT "entity_tags_pk" PRIMARY KEY("tag_id","entity_type","entity_id")
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"direction" "ledger_direction" NOT NULL,
	"entry_type" "ledger_entry_type" NOT NULL,
	"amount_kobo" bigint NOT NULL,
	"order_id" uuid,
	"bill_id" uuid,
	"supplier_id" uuid,
	"product_id" uuid,
	"spend_category_id" uuid,
	"reversed_entry_id" uuid,
	"transfer_group_id" uuid,
	"payment_method" "payment_method",
	"is_recurring" boolean DEFAULT false NOT NULL,
	"reference" text,
	"note" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "ledger_entries_amount_positive" CHECK ("ledger_entries"."amount_kobo" > 0),
	CONSTRAINT "ledger_entries_no_self_reversal" CHECK ("ledger_entries"."reversed_entry_id" IS NULL OR "ledger_entries"."reversed_entry_id" != "ledger_entries"."id")
);
--> statement-breakpoint
CREATE TABLE "spend_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"accounting_group" "accounting_group" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spend_categories_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "spend_categories_vendor_id_slug_uniq" UNIQUE("vendor_id","slug")
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"phone" text,
	"category" text,
	"bank_details" text,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "suppliers_vendor_id_slug_uniq" UNIQUE("vendor_id","slug")
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"color" text,
	CONSTRAINT "tags_vendor_id_id_uniq" UNIQUE("vendor_id","id"),
	CONSTRAINT "tags_vendor_id_slug_uniq" UNIQUE("vendor_id","slug")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_channels" ADD CONSTRAINT "sales_channels_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_members" ADD CONSTRAINT "vendor_members_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_members" ADD CONSTRAINT "vendor_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_variant_fk" FOREIGN KEY ("vendor_id","variant_id") REFERENCES "public"."product_variants"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_order_fk" FOREIGN KEY ("vendor_id","order_id") REFERENCES "public"."orders"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_ledger_fk" FOREIGN KEY ("vendor_id","ledger_entry_id") REFERENCES "public"."ledger_entries"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_vendor_product_fk" FOREIGN KEY ("vendor_id","product_id") REFERENCES "public"."products"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_vendor_category_fk" FOREIGN KEY ("vendor_id","category_id") REFERENCES "public"."categories"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_vendor_order_fk" FOREIGN KEY ("vendor_id","order_id") REFERENCES "public"."orders"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_vendor_variant_fk" FOREIGN KEY ("vendor_id","variant_id") REFERENCES "public"."product_variants"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_customer_fk" FOREIGN KEY ("vendor_id","customer_id") REFERENCES "public"."customers"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_sales_channel_fk" FOREIGN KEY ("vendor_id","sales_channel_id") REFERENCES "public"."sales_channels"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_vendor_discount_fk" FOREIGN KEY ("vendor_id","discount_id") REFERENCES "public"."discounts"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_reconciliations" ADD CONSTRAINT "account_reconciliations_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_reconciliations" ADD CONSTRAINT "account_reconciliations_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_reconciliations" ADD CONSTRAINT "reconciliations_vendor_account_fk" FOREIGN KEY ("vendor_id","account_id") REFERENCES "public"."financial_accounts"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_reconciliations" ADD CONSTRAINT "reconciliations_vendor_adjustment_fk" FOREIGN KEY ("vendor_id","adjustment_entry_id") REFERENCES "public"."ledger_entries"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_vendor_supplier_fk" FOREIGN KEY ("vendor_id","supplier_id") REFERENCES "public"."suppliers"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_vendor_spend_category_fk" FOREIGN KEY ("vendor_id","spend_category_id") REFERENCES "public"."spend_categories"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_vendor_spend_category_fk" FOREIGN KEY ("vendor_id","spend_category_id") REFERENCES "public"."spend_categories"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_tags" ADD CONSTRAINT "entity_tags_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_tags" ADD CONSTRAINT "entity_tags_vendor_tag_fk" FOREIGN KEY ("vendor_id","tag_id") REFERENCES "public"."tags"("vendor_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_account_fk" FOREIGN KEY ("vendor_id","account_id") REFERENCES "public"."financial_accounts"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_order_fk" FOREIGN KEY ("vendor_id","order_id") REFERENCES "public"."orders"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_bill_fk" FOREIGN KEY ("vendor_id","bill_id") REFERENCES "public"."bills"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_supplier_fk" FOREIGN KEY ("vendor_id","supplier_id") REFERENCES "public"."suppliers"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_product_fk" FOREIGN KEY ("vendor_id","product_id") REFERENCES "public"."products"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_spend_category_fk" FOREIGN KEY ("vendor_id","spend_category_id") REFERENCES "public"."spend_categories"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_vendor_reversed_fk" FOREIGN KEY ("vendor_id","reversed_entry_id") REFERENCES "public"."ledger_entries"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spend_categories" ADD CONSTRAINT "spend_categories_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "financial_accounts_default_checkout_idx" ON "financial_accounts" USING btree ("vendor_id") WHERE "financial_accounts"."is_default_checkout" = true;--> statement-breakpoint
CREATE INDEX "vendor_members_user_id_idx" ON "vendor_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "inventory_movements_vendor_variant_created_idx" ON "inventory_movements" USING btree ("vendor_id","variant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_vendor_sku_uniq" ON "product_variants" USING btree ("vendor_id","sku") WHERE "product_variants"."sku" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "product_variants_product_default_uniq" ON "product_variants" USING btree ("product_id") WHERE "product_variants"."is_default" = true;--> statement-breakpoint
CREATE INDEX "products_vendor_category_active_idx" ON "products" USING btree ("vendor_id","category_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_vendor_phone_active_uniq" ON "customers" USING btree ("vendor_id","phone") WHERE "customers"."phone" IS NOT NULL AND "customers"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_vendor_instagram_active_uniq" ON "customers" USING btree ("vendor_id","instagram_handle") WHERE "customers"."instagram_handle" IS NOT NULL AND "customers"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "discounts_vendor_code_uniq" ON "discounts" USING btree ("vendor_id","code") WHERE "discounts"."code" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "order_items_vendor_order_idx" ON "order_items" USING btree ("vendor_id","order_id");--> statement-breakpoint
CREATE INDEX "orders_vendor_created_idx" ON "orders" USING btree ("vendor_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_vendor_payment_status_idx" ON "orders" USING btree ("vendor_id","payment_status");--> statement-breakpoint
CREATE INDEX "orders_vendor_fulfillment_status_idx" ON "orders" USING btree ("vendor_id","fulfillment_status");--> statement-breakpoint
CREATE INDEX "orders_vendor_customer_idx" ON "orders" USING btree ("vendor_id","customer_id");--> statement-breakpoint
CREATE INDEX "reconciliations_vendor_account_date_idx" ON "account_reconciliations" USING btree ("vendor_id","account_id","reconciled_at");--> statement-breakpoint
CREATE INDEX "audit_logs_vendor_created_idx" ON "audit_logs" USING btree ("vendor_id","created_at");--> statement-breakpoint
CREATE INDEX "bills_vendor_status_due_idx" ON "bills" USING btree ("vendor_id","status","due_date");--> statement-breakpoint
CREATE INDEX "entity_tags_vendor_entity_idx" ON "entity_tags" USING btree ("vendor_id","entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_reversed_entry_uniq" ON "ledger_entries" USING btree ("reversed_entry_id") WHERE "ledger_entries"."reversed_entry_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ledger_entries_vendor_occurred_idx" ON "ledger_entries" USING btree ("vendor_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_vendor_account_occurred_idx" ON "ledger_entries" USING btree ("vendor_id","account_id","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_vendor_type_occurred_idx" ON "ledger_entries" USING btree ("vendor_id","entry_type","occurred_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_vendor_category_occurred_idx" ON "ledger_entries" USING btree ("vendor_id","spend_category_id","occurred_at");