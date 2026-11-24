CREATE TYPE "public"."order_stock_state" AS ENUM('NONE', 'RESERVED', 'DEDUCTED');--> statement-breakpoint
ALTER TYPE "public"."audit_entity_type" ADD VALUE 'CUSTOMER' BEFORE 'PRODUCT';--> statement-breakpoint
ALTER TABLE "order_items" DROP CONSTRAINT "order_items_unit_cost_non_negative";--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "unit_cost_kobo" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "order_items" ALTER COLUMN "unit_cost_kobo" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "unit_label_snapshot" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "created_by_user_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "stock_state" "order_stock_state" DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ordered_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_due_date" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cancel_reason" text;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customers_vendor_name_idx" ON "customers" USING btree ("vendor_id","name");--> statement-breakpoint
CREATE INDEX "orders_vendor_ordered_at_idx" ON "orders" USING btree ("vendor_id","ordered_at");--> statement-breakpoint
ALTER TABLE "orders" DROP COLUMN "stock_deducted";--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_phone_not_blank" CHECK ("customers"."phone" IS NULL OR btrim("customers"."phone") <> '');--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_instagram_not_blank" CHECK ("customers"."instagram_handle" IS NULL OR btrim("customers"."instagram_handle") <> '');--> statement-breakpoint
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_used_lte_max" CHECK ("discounts"."max_uses" IS NULL OR "discounts"."used_count" <= "discounts"."max_uses");--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_unit_cost_non_negative" CHECK ("order_items"."unit_cost_kobo" IS NULL OR "order_items"."unit_cost_kobo" >= 0);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_lte_subtotal" CHECK ("orders"."discount_kobo" <= "orders"."subtotal_kobo");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_math" CHECK ("orders"."total_kobo" = "orders"."subtotal_kobo" - "orders"."discount_kobo" + "orders"."tax_kobo" + "orders"."delivery_fee_kobo");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_paid_lte_total" CHECK ("orders"."amount_paid_kobo" <= "orders"."total_kobo");