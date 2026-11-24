import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import sharp from "sharp";
import { db } from "@/db";
import { vendors } from "@/db/schema/identity";
import { orders } from "@/db/schema/sales";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 24_000_000;
const MAX_REQUEST_BYTES = MAX_BYTES + 64 * 1024;
const BLOB_READ_WRITE_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

class UploadRequestTooLargeError extends Error { }

async function readBoundedBody(request: Request) {
    const reader = request.body?.getReader();
    if (!reader) return new Uint8Array();

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_REQUEST_BYTES) {
            await reader.cancel();
            throw new UploadRequestTooLargeError();
        }
        chunks.push(value);
    }

    const body = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return body;
}

export async function POST(request: Request) {
    try {
        const origin = request.headers.get("origin");
        let isSameOrigin = false;
        try {
            isSameOrigin =
                Boolean(origin) &&
                new URL(origin!).origin === new URL(request.url).origin;
        } catch {
            isSameOrigin = false;
        }
        if (!isSameOrigin) {
            return NextResponse.json(
                { ok: false, error: "Upload request was not from this site." },
                { status: 403 },
            );
        }

        const contentLength = Number(request.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
            return NextResponse.json(
                { ok: false, error: "Receipt image must be 4 MB or smaller." },
                { status: 413 },
            );
        }

        let formData: FormData;
        try {
            const body = await readBoundedBody(request);
            formData = await new Request(request.url, {
                method: "POST",
                headers: request.headers,
                body,
            }).formData();
        } catch (error) {
            if (error instanceof UploadRequestTooLargeError) {
                return NextResponse.json(
                    { ok: false, error: "Receipt image must be 4 MB or smaller." },
                    { status: 413 },
                );
            }
            return NextResponse.json(
                { ok: false, error: "Could not read the uploaded receipt." },
                { status: 400 },
            );
        }

        const slug = String(formData.get("slug") ?? "").trim().toLowerCase();
        const trackingToken = String(formData.get("trackingToken") ?? "").trim();
        const file = formData.get("file");

        if (!slug || trackingToken.length < 16) {
            return NextResponse.json(
                { ok: false, error: "Invalid order tracking session." },
                { status: 400 },
            );
        }

        const [vendor] = await db
            .select({ id: vendors.id })
            .from(vendors)
            .where(eq(vendors.slug, slug));

        if (!vendor) {
            return NextResponse.json(
                { ok: false, error: "Storefront not found." },
                { status: 404 },
            );
        }

        const [order] = await db
            .select({
                id: orders.id,
                fulfillmentStatus: orders.fulfillmentStatus,
                paymentStatus: orders.paymentStatus,
            })
            .from(orders)
            .where(
                and(
                    eq(orders.vendorId, vendor.id),
                    eq(orders.trackingToken, trackingToken),
                ),
            );

        if (!order) {
            return NextResponse.json(
                { ok: false, error: "Order not found." },
                { status: 404 },
            );
        }
        if (order.fulfillmentStatus === "CANCELLED") {
            return NextResponse.json(
                { ok: false, error: "This order has expired or been cancelled." },
                { status: 400 },
            );
        }
        if (order.paymentStatus === "PAID") {
            return NextResponse.json(
                { ok: false, error: "Payment for this order is already confirmed." },
                { status: 400 },
            );
        }

        if (!(file instanceof File) || file.size === 0) {
            return NextResponse.json(
                { ok: false, error: "Select a receipt screenshot to upload." },
                { status: 400 },
            );
        }
        if (file.size > MAX_BYTES) {
            return NextResponse.json(
                { ok: false, error: "Receipt image must be 4 MB or smaller." },
                { status: 413 },
            );
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const image = sharp(buffer, {
            failOn: "error",
            limitInputPixels: MAX_IMAGE_PIXELS,
            animated: false,
        });

        let metadata: Awaited<ReturnType<typeof image.metadata>>;
        try {
            metadata = await image.metadata();
        } catch {
            return NextResponse.json(
                { ok: false, error: "This image is damaged or unsupported." },
                { status: 400 },
            );
        }
        if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) {
            return NextResponse.json(
                { ok: false, error: "Only JPG, PNG, and WebP screenshots are supported." },
                { status: 400 },
            );
        }

        const imageBytes = await image
            .timeout({ seconds: 10 })
            .rotate()
            .resize({
                width: 1600,
                height: 1600,
                fit: "inside",
                withoutEnlargement: true,
            })
            .webp({ quality: 82 })
            .toBuffer();

        if (!BLOB_READ_WRITE_TOKEN) {
            return NextResponse.json(
                {
                    ok: false,
                    error:
                        "Screenshot upload is not configured yet. Use the USSD / Sender Name tab instead.",
                },
                { status: 503 },
            );
        }

        const blobPathname = `payment-proofs/${vendor.id}/${order.id}/${randomUUID()}.webp`;
        const blob = await put(blobPathname, imageBytes, {
            access: "public",
            addRandomSuffix: false,
            contentType: "image/webp",
            token: BLOB_READ_WRITE_TOKEN,
        });

        return NextResponse.json({ ok: true, url: blob.url });
    } catch (error) {
        console.error("[storefront/payment-proof] Upload failed:", error);
        return NextResponse.json(
            { ok: false, error: "Could not upload receipt right now. Please try again." },
            { status: 500 },
        );
    }
}