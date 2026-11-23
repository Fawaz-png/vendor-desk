import { eq } from "drizzle-orm";
import { db } from "@/db";
import { productImageUploads } from "@/db/schema";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ imageId: string }> },
) {
    const { imageId } = await params;
    if (!UUID_PATTERN.test(imageId)) {
        return new Response("Not found", { status: 404 });
    }

    const [image] = await db
        .select({
            contentType: productImageUploads.contentType,
            dataBase64: productImageUploads.dataBase64,
        })
        .from(productImageUploads)
        .where(eq(productImageUploads.id, imageId))
        .limit(1);

    if (!image) {
        return new Response("Not found", { status: 404 });
    }
    if (!image.dataBase64) {
        return new Response("Not found", { status: 404 });
    }
    if (!IMAGE_TYPES.has(image.contentType)) {
        console.error("Product image has an unsupported stored content type.", {
            imageId,
        });
        return new Response("Image unavailable", { status: 500 });
    }

    const imageBytes = Buffer.from(image.dataBase64, "base64");
    return new Response(new Uint8Array(imageBytes), {
        headers: {
            "Content-Type": image.contentType,
            "Content-Length": String(imageBytes.byteLength),
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
        },
    });
}
