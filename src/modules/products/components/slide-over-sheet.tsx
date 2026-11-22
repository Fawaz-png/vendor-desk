"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

type SlideOverSheetProps = {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    width?: "md" | "lg" | "xl";
    footer?: React.ReactNode;
    children: React.ReactNode;
};

const WIDTH_CLASSES: Record<NonNullable<SlideOverSheetProps["width"]>, string> = {
    md: "sm:max-w-md",
    lg: "sm:max-w-xl",
    xl: "sm:max-w-2xl",
};

export function SlideOverSheet({
    open,
    onClose,
    title,
    subtitle,
    width = "lg",
    footer,
    children,
}: SlideOverSheetProps) {
    useEffect(() => {
        if (!open) return;

        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        function handleKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") {
                onClose();
            }
        }

        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div
            className="no-print fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
        >
            {/* Backdrop */}
            <div
                className="fixed inset-0 bg-foreground/35 backdrop-blur-[1px] transition-opacity"
                onClick={onClose}
                aria-hidden="true"
            />

            {/* Panel */}
            <div
                className={[
                    "relative z-10 flex h-full w-full flex-col bg-card shadow-2xl border-l border-border",
                    "mt-auto max-h-[94dvh] rounded-t-2xl sm:mt-0 sm:max-h-full sm:rounded-none",
                    WIDTH_CLASSES[width],
                ].join(" ")}
            >
                {/* Sticky Header */}
                <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
                    <div className="min-w-0">
                        <h2
                            id="sheet-title"
                            className="truncate text-base font-semibold text-foreground"
                        >
                            {title}
                        </h2>
                        {subtitle && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                                {subtitle}
                            </p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close panel"
                        className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Scrollable Body */}
                <div className="flex-1 overflow-y-auto px-5 py-4">
                    {children}
                </div>

                {/* Sticky Footer */}
                {footer && (
                    <div className="border-t border-border bg-background/70 px-5 py-3.5">
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}