ALTER TABLE "product_image_uploads" ALTER COLUMN "data_base64" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "product_image_uploads" ADD COLUMN "blob_url" text;--> statement-breakpoint
ALTER TABLE "product_image_uploads" ADD COLUMN "blob_pathname" text;--> statement-breakpoint
ALTER TABLE "product_image_uploads" ADD COLUMN "byte_size" integer;