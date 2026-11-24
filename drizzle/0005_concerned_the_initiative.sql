ALTER TABLE "orders" ADD COLUMN "tracking_token" text DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rider_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rider_phone" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "rider_fee_kobo" bigint;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "estimated_delivery_note" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "reservation_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_claimed_sender_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_claimed_bank" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_proof_url" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_confirmed_delivery_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_tracking_token_uniq" ON "orders" USING btree ("tracking_token");--> statement-breakpoint
CREATE INDEX "orders_vendor_reservation_expires_idx" ON "orders" USING btree ("vendor_id","reservation_expires_at") WHERE "orders"."reservation_expires_at" IS NOT NULL AND "orders"."stock_state" = 'RESERVED';--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_rider_fee_non_negative" CHECK ("orders"."rider_fee_kobo" IS NULL OR "orders"."rider_fee_kobo" >= 0);