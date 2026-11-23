import {
    index,
    integer,
    pgTable,
    text,
    timestamp,
    uuid,
} from "drizzle-orm/pg-core";
import { vendors } from "./identity";

export const productImageUploads = pgTable(
    "product_image_uploads",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        vendorId: uuid("vendor_id")
            .notNull()
            .references(() => vendors.id, { onDelete: "cascade" }),
        contentType: text("content_type").notNull(),
        dataBase64: text("data_base64"),
        blobUrl: text("blob_url"),
        blobPathname: text("blob_pathname"),
        byteSize: integer("byte_size"),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [index("product_image_uploads_vendor_id_idx").on(table.vendorId)],
);
