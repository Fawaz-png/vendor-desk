CREATE TYPE "public"."product_status" AS ENUM('DRAFT', 'ACTIVE', 'ARCHIVED');--> statement-breakpoint
ALTER TYPE "public"."inventory_movement_reason" ADD VALUE 'OPENING_STOCK' BEFORE 'PRODUCTION_BATCH';--> statement-breakpoint
ALTER TYPE "public"."inventory_movement_reason" ADD VALUE 'PROMO_GIFT';--> statement-breakpoint
ALTER TYPE "public"."inventory_movement_reason" ADD VALUE 'THEFT_LOSS';--> statement-breakpoint
ALTER TYPE "public"."inventory_movement_reason" ADD VALUE 'RESTOCK_REVERSAL';--> statement-breakpoint
ALTER TYPE "public"."product_type" ADD VALUE 'DIGITAL';--> statement-breakpoint
CREATE TABLE "product_price_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"min_qty" integer NOT NULL,
	"unit_price_kobo" bigint NOT NULL,
	"label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_price_tiers_variant_min_qty_uniq" UNIQUE("variant_id","min_qty"),
	CONSTRAINT "product_price_tiers_min_qty_gte_two" CHECK ("product_price_tiers"."min_qty" >= 2),
	CONSTRAINT "product_price_tiers_unit_price_non_negative" CHECK ("product_price_tiers"."unit_price_kobo" >= 0)
);
--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "product_variants_cost_price_non_negative";--> statement-breakpoint
ALTER TABLE "product_variants" DROP CONSTRAINT "product_variants_low_stock_non_negative";--> statement-breakpoint
DROP INDEX "products_vendor_category_active_idx";--> statement-breakpoint
ALTER TABLE "product_variants" ALTER COLUMN "cost_price_kobo" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "product_variants" ALTER COLUMN "cost_price_kobo" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ALTER COLUMN "low_stock_threshold" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "product_variants" ALTER COLUMN "low_stock_threshold" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN "bill_id" uuid;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD COLUMN "reversed_movement_id" uuid;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "compare_at_price_kobo" bigint;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "allow_backorder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "product_variants" ADD COLUMN "reserved_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "status" "product_status" DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "unit" text;--> statement-breakpoint
ALTER TABLE "product_price_tiers" ADD CONSTRAINT "product_price_tiers_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price_tiers" ADD CONSTRAINT "product_price_tiers_vendor_variant_fk" FOREIGN KEY ("vendor_id","variant_id") REFERENCES "public"."product_variants"("vendor_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_bill_fk" FOREIGN KEY ("vendor_id","bill_id") REFERENCES "public"."bills"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_id_id_uniq" UNIQUE("vendor_id","id");--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_vendor_reversed_fk" FOREIGN KEY ("vendor_id","reversed_movement_id") REFERENCES "public"."inventory_movements"("vendor_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_movements_reversed_movement_uniq" ON "inventory_movements" USING btree ("reversed_movement_id") WHERE "inventory_movements"."reversed_movement_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "products_vendor_category_status_idx" ON "products" USING btree ("vendor_id","category_id","status");--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN "is_active";--> statement-breakpoint

ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_no_self_reversal" CHECK ("inventory_movements"."reversed_movement_id" IS NULL OR "inventory_movements"."reversed_movement_id" != "inventory_movements"."id");--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_compare_at_price_non_negative" CHECK ("product_variants"."compare_at_price_kobo" IS NULL OR "product_variants"."compare_at_price_kobo" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_reserved_qty_non_negative" CHECK ("product_variants"."reserved_quantity" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_cost_price_non_negative" CHECK ("product_variants"."cost_price_kobo" IS NULL OR "product_variants"."cost_price_kobo" >= 0);--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_low_stock_non_negative" CHECK ("product_variants"."low_stock_threshold" IS NULL OR "product_variants"."low_stock_threshold" >= 0);