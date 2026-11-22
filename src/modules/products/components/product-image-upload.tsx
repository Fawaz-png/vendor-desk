"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { ImagePlus, Loader2, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";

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

    async function uploadFile(file: File) {
        if (file.size > 4 * 1024 * 1024) {
            toast.error("Photo must be 4 MB or smaller.");
            return;
        }

        setUploading(true);
        try {
            const formData = new FormData();
            formData.append("file", file);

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
        } catch {
            toast.error("Network error while uploading photo.");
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
                            Shown in your catalog grid and storefront.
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
                                JPG, PNG, or WebP · Max 4 MB
                            </p>
                        </>
                    )}
                </button>
            )}
        </div>
    );
}
