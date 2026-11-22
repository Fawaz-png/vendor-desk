import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getVendorContext } from "@/shared/auth/session";

const MAX_BYTES = 4 * 1024 * 1024;

function detectImageExtension(buffer: Buffer): "jpg" | "png" | "webp" | null {
    if (buffer.length < 12) return null;

    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return "jpg";
    }

    if (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
    ) {
        return "png";
    }

    if (
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
        return "webp";
    }

    return null;
}

export async function POST(request: Request) {
    try {
        const ctx = await getVendorContext();
        if (!ctx?.vendor || !ctx.role) {
            return NextResponse.json(
                { ok: false, error: "Please sign in to upload product photos." },
                { status: 401 },
            );
        }

        const contentLength = Number(request.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 64 * 1024) {
            return NextResponse.json(
                { ok: false, error: "Photo must be 4 MB or smaller." },
                { status: 413 },
            );
        }

        const formData = await request.formData();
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
        const extension = detectImageExtension(buffer);
        if (!extension) {
            return NextResponse.json(
                {
                    ok: false,
                    error: "Only JPG, PNG, and WebP images are supported.",
                },
                { status: 400 },
            );
        }

        const vendorId = ctx.vendor.id.replace(/[^a-zA-Z0-9_-]/g, "");
        const fileName = `${randomUUID()}.${extension}`;
        const relativeDirectory = path.join("uploads", "products", vendorId);
        const absoluteDirectory = path.join(
            process.cwd(),
            "public",
            relativeDirectory,
        );

        await mkdir(absoluteDirectory, { recursive: true });
        await writeFile(path.join(absoluteDirectory, fileName), buffer, {
            flag: "wx",
        });

        return NextResponse.json({
            ok: true,
            url: `/uploads/products/${vendorId}/${fileName}`,
        });
    } catch (error) {
        console.error("Product image upload failed.", error);
        return NextResponse.json(
            { ok: false, error: "Could not upload image. Please try again." },
            { status: 500 },
        );
    }
}
