import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { del, put } from "@vercel/blob";
import sharp from "sharp";
import { db } from "@/db";
import { productImageUploads, vendors } from "@/db/schema";
import { getVendorContext } from "@/shared/auth/session";

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 24_000_000;
const MAX_WORKSPACE_STORAGE_BYTES = 128 * 1024 * 1024;
const MAX_UPLOADS_PER_HOUR = 20;
const MAX_REQUEST_BYTES = MAX_BYTES + 64 * 1024;
const BLOB_READ_WRITE_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

class UploadRequestTooLargeError extends Error {}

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

        const ctx = await getVendorContext();
        if (!ctx?.vendor || !ctx.role) {
            return NextResponse.json(
                { ok: false, error: "Please sign in to upload product photos." },
                { status: 401 },
            );
        }

        const contentLength = Number(request.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
            return NextResponse.json(
                { ok: false, error: "Photo must be 4 MB or smaller." },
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
                    { ok: false, error: "Photo must be 4 MB or smaller." },
                    { status: 413 },
                );
            }
            if (error instanceof TypeError) {
                return NextResponse.json(
                    { ok: false, error: "Could not read the uploaded photo." },
                    { status: 400 },
                );
            }
            throw error;
        }
        const file = formData.get("file");

        if (!(file instanceof File)) {
            return NextResponse.json(
                { ok: false, error: "No image file received." },
                { status: 400 },
            );
        }

        if (file.size === 0) {
            return NextResponse.json(
                { ok: false, error: "The selected file is empty." },
                { status: 400 },
            );
        }

        if (file.size > MAX_BYTES) {
            return NextResponse.json(
                { ok: false, error: "Photo must be 4 MB or smaller." },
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
        } catch (error) {
            console.warn("Product image header could not be decoded.", error);
            return NextResponse.json(
                { ok: false, error: "This photo is damaged or unsupported. Try another one." },
                { status: 400 },
            );
        }
        if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) {
            return NextResponse.json(
                {
                    ok: false,
                    error: "Only JPG, PNG, and WebP images are supported.",
                },
                { status: 400 },
            );
        }

        let imageBytes: Buffer;
        try {
            imageBytes = await image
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
        } catch (error) {
            console.warn("Product image could not be decoded.", error);
            return NextResponse.json(
                { ok: false, error: "This photo is damaged or unsupported. Try another one." },
                { status: 400 },
            );
        }

        if (imageBytes.length > MAX_BYTES) {
            return NextResponse.json(
                { ok: false, error: "Processed photo must be 4 MB or smaller." },
                { status: 413 },
            );
        }

        if (!BLOB_READ_WRITE_TOKEN) {
            console.error("Product photo storage is not configured.");
            return NextResponse.json(
                { ok: false, error: "Photo uploads are not set up yet. Please try again later." },
                { status: 503 },
            );
        }

        const blobPathname = `products/${ctx.vendor.id}/${randomUUID()}.webp`;
        const reservationId = randomUUID();
        const reservation = await db.transaction(async (tx) => {
            const [lockedVendor] = await tx
                .select({ id: vendors.id })
                .from(vendors)
                .where(eq(vendors.id, ctx.vendor.id))
                .for("update");
            if (!lockedVendor) {
                return { kind: "workspace-missing" as const };
            }

            await tx
                .delete(productImageUploads)
                .where(
                    and(
                        eq(productImageUploads.vendorId, ctx.vendor.id),
                        isNull(productImageUploads.blobUrl),
                        isNull(productImageUploads.dataBase64),
                        lt(
                            productImageUploads.createdAt,
                            new Date(Date.now() - 30 * 60 * 1000),
                        ),
                    ),
                );
            const [usage] = await tx
                .select({
                    bytes: sql<string>`coalesce(sum(coalesce(${productImageUploads.byteSize}, octet_length(decode(${productImageUploads.dataBase64}, 'base64')))), 0)::text`,
                    recentUploads: sql<string>`count(*) filter (where ${productImageUploads.createdAt} >= ${new Date(Date.now() - 60 * 60 * 1000)})::text`,
                })
                .from(productImageUploads)
                .where(eq(productImageUploads.vendorId, ctx.vendor.id));
            const usedBytes = Number(usage?.bytes ?? 0);
            const recentUploads = Number(usage?.recentUploads ?? 0);

            if (recentUploads >= MAX_UPLOADS_PER_HOUR) {
                return { kind: "rate-limited" as const };
            }
            if (usedBytes + imageBytes.length > MAX_WORKSPACE_STORAGE_BYTES) {
                return { kind: "quota-exceeded" as const };
            }

            await tx.insert(productImageUploads).values({
                id: reservationId,
                vendorId: ctx.vendor.id,
                contentType: "image/webp",
                blobPathname,
                byteSize: imageBytes.length,
            });
            return { kind: "reserved" as const, id: reservationId };
        });

        if (reservation.kind === "rate-limited") {
            return NextResponse.json(
                { ok: false, error: "You’ve reached the photo upload limit. Try again in an hour." },
                { status: 429, headers: { "Retry-After": "3600" } },
            );
        }
        if (reservation.kind === "quota-exceeded") {
            return NextResponse.json(
                { ok: false, error: "This workspace has reached its photo storage limit. Please contact support for help." },
                { status: 413 },
            );
        }
        if (reservation.kind === "workspace-missing") {
            return NextResponse.json(
                { ok: false, error: "Workspace not found." },
                { status: 404 },
            );
        }

        let blobUrl: string | null = null;
        try {
            const blob = await put(blobPathname, imageBytes, {
                access: "public",
                addRandomSuffix: false,
                contentType: "image/webp",
                token: BLOB_READ_WRITE_TOKEN,
            });
            blobUrl = blob.url;
            const [savedUpload] = await db
                .update(productImageUploads)
                .set({ blobUrl: blob.url, blobPathname: blob.pathname })
                .where(
                    and(
                        eq(productImageUploads.id, reservation.id),
                        eq(productImageUploads.vendorId, ctx.vendor.id),
                    ),
                )
                .returning({ id: productImageUploads.id });
            if (!savedUpload) {
                throw new Error("Product photo reservation disappeared.");
            }

            return NextResponse.json({ ok: true, url: blob.url });
        } catch (error) {
            if (blobUrl) {
                try {
                    await del(blobUrl, { token: BLOB_READ_WRITE_TOKEN });
                } catch (cleanupError) {
                    console.error("Could not remove an unrecorded product photo.", {
                        blobPathname,
                        error: cleanupError,
                    });
                }
            }
            try {
                await db
                    .delete(productImageUploads)
                    .where(eq(productImageUploads.id, reservation.id));
            } catch (cleanupError) {
                console.error("Could not remove a product photo reservation.", {
                    reservationId: reservation.id,
                    error: cleanupError,
                });
            }
            throw error;
        }
    } catch (error) {
        console.error("Product image upload failed.", error);
        return NextResponse.json(
            { ok: false, error: "Could not upload image. Please try again." },
            { status: 500 },
        );
    }
}
