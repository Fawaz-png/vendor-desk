"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ImagePlus, Loader2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_EDGE = 1600;

type ProductImageUploadProps = {
    value: string;
    onChange: (url: string) => void;
    disabled?: boolean;
};

export function ProductImageUpload({
    value,
    onChange,
    disabled = false,
}: ProductImageUploadProps) {
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [uploading, setUploading] = useState(false);
    const [dragging, setDragging] = useState(false);

    async function compressImage(file: File): Promise<File> {
        const bitmap = await createImageBitmap(file);
        try {
            const scale = Math.min(
                1,
                MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height),
            );
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Could not prepare the photo for upload.");
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

            const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob(resolve, "image/webp", 0.82),
            );
            if (!blob) throw new Error("Could not compress the selected photo.");
            return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.webp`, {
                type: "image/webp",
                lastModified: file.lastModified,
            });
        } finally {
            bitmap.close();
        }
    }

    async function uploadFile(file: File) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
            toast.error("Choose a JPG, PNG, or WebP photo.");
            return;
        }
        if (file.size > MAX_SOURCE_BYTES) {
            toast.error("Photo must be 20 MB or smaller before compression.");
            return;
        }

        setUploading(true);
        try {
            const compressedFile = await compressImage(file);
            if (compressedFile.size > MAX_UPLOAD_BYTES) {
                toast.error("Compressed photo must be 4 MB or smaller.");
                return;
            }
            const formData = new FormData();
            formData.append("file", compressedFile);

            const response = await fetch("/api/uploads/product-image", {
                method: "POST",
                body: formData,
            });
            const json = (await response.json()) as {
                ok?: boolean;
                url?: string;
                error?: string;
            };

            if (!response.ok || !json.ok || !json.url) {
                toast.error(json.error ?? "Could not upload photo.");
                return;
            }

            onChange(json.url);
            toast.success("Photo uploaded");
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? error.message
                    : "Could not prepare or upload the photo.",
            );
        } finally {
            setUploading(false);
            if (inputRef.current) inputRef.current.value = "";
        }
    }

    function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        if (file) void uploadFile(file);
    }

    function handleDrop(event: DragEvent<HTMLButtonElement>) {
        event.preventDefault();
        setDragging(false);
        if (disabled || uploading) return;
        const file = event.dataTransfer.files[0];
        if (file) void uploadFile(file);
    }

    return (
        <div className="space-y-2">
            <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={disabled || uploading}
                onChange={handleFileChange}
                className="hidden"
            />

            {value ? (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={value}
                        alt="Product preview"
                        className="h-16 w-16 shrink-0 rounded-lg border border-border object-cover"
                    />
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-foreground">
                            Product photo ready
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                            This photo appears beside the item in your list and public shop.
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                            <button
                                type="button"
                                disabled={disabled || uploading}
                                onClick={() => inputRef.current?.click()}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/60 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-secondary"
                            >
                                <ImagePlus className="h-3 w-3" />
                                Replace
                            </button>
                            <button
                                type="button"
                                disabled={disabled || uploading}
                                onClick={() => onChange("")}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-destructive hover:bg-destructive/10"
                            >
                                <Trash2 className="h-3 w-3" />
                                Remove
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                <button
                    type="button"
                    disabled={disabled || uploading}
                    onClick={() => inputRef.current?.click()}
                    onDragOver={(event) => {
                        event.preventDefault();
                        setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleDrop}
                    className={[
                        "flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition-colors",
                        dragging
                            ? "border-foreground bg-secondary"
                            : "border-border bg-card hover:border-foreground/40 hover:bg-secondary/40",
                        uploading ? "opacity-70" : "",
                    ].join(" ")}
                >
                    {uploading ? (
                        <>
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                            <p className="mt-2 text-xs font-medium text-foreground">
                                Uploading photo...
                            </p>
                        </>
                    ) : (
                        <>
                            <UploadCloud className="h-5 w-5 text-muted-foreground" />
                            <p className="mt-2 text-xs font-medium text-foreground">
                                Tap to upload a photo{" "}
                                <span className="font-normal text-muted-foreground">
                                    or drag &amp; drop
                                </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                                JPG, PNG, or WebP · up to 20 MB before automatic compression
                            </p>
                        </>
                    )}
                </button>
            )}
        </div>
    );
}
