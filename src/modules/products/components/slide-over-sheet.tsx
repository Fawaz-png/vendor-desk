"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

type SlideOverSheetProps = {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    width?: "md" | "lg" | "xl";
    mobileFullScreen?: boolean;
    footer?: React.ReactNode;
    children: React.ReactNode;
};

const WIDTH_CLASSES: Record<NonNullable<SlideOverSheetProps["width"]>, string> = {
    md: "sm:max-w-md",
    lg: "sm:max-w-xl",
    xl: "sm:max-w-2xl",
};

const activeScrollLocks = new Set<symbol>();
let previousBodyOverflow = "";
let previousDocumentOverflow = "";

function acquirePageScrollLock(): () => void {
    const lock = Symbol("slide-over-scroll-lock");

    if (activeScrollLocks.size === 0) {
        const currentBodyOverflow = document.body.style.overflow;
        const currentDocumentOverflow = document.documentElement.style.overflow;
        previousBodyOverflow =
            currentBodyOverflow === "hidden" ? "" : currentBodyOverflow;
        previousDocumentOverflow =
            currentDocumentOverflow === "hidden" ? "" : currentDocumentOverflow;
        document.body.style.overflow = "hidden";
        document.documentElement.style.overflow = "hidden";
    }

    activeScrollLocks.add(lock);

    return () => {
        if (!activeScrollLocks.delete(lock) || activeScrollLocks.size > 0) return;
        document.body.style.overflow = previousBodyOverflow;
        document.documentElement.style.overflow = previousDocumentOverflow;
    };
}

export function SlideOverSheet({
    open,
    onClose,
    title,
    subtitle,
    width = "lg",
    mobileFullScreen = false,
    footer,
    children,
}: SlideOverSheetProps) {
    const titleId = useId();
    const panelRef = useRef<HTMLDivElement | null>(null);
    const touchStartY = useRef<number | null>(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (!open) return;

        const previouslyFocused = document.activeElement as HTMLElement | null;
        const releaseScrollLock = acquirePageScrollLock();
        panelRef.current?.focus();

        function handleKeyDown(e: KeyboardEvent) {
            if (e.key === "Escape") {
                onCloseRef.current();
                return;
            }
            if (e.key === "Tab" && panelRef.current) {
                const focusable = panelRef.current.querySelectorAll<HTMLElement>(
                    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
                );
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) {
                    e.preventDefault();
                } else if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        }

        window.addEventListener("keydown", handleKeyDown);
        return () => {
            releaseScrollLock();
            window.removeEventListener("keydown", handleKeyDown);
            previouslyFocused?.focus();
        };
    }, [open]);

    if (!open) return null;

    return (
        <div
            className="no-print fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
        >
            {/* Backdrop */}
            <div
                className="fixed inset-0 bg-foreground/35 backdrop-blur-[1px] transition-opacity"
                onClick={onClose}
                aria-hidden="true"
            />

            {/* Panel */}
            <div
                ref={panelRef}
                tabIndex={-1}
                className={[
                    "relative z-10 flex min-h-0 w-full flex-col border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none",
                    mobileFullScreen
                        ? "h-[100dvh] max-h-[100dvh] rounded-none border-x-0 border-t-0"
                        : "max-h-[92dvh] rounded-t-2xl border-t",
                    "sm:h-full sm:max-h-full sm:rounded-none sm:border-l sm:border-t-0 sm:pb-0",
                    WIDTH_CLASSES[width],
                ].join(" ")}
            >
                {/* Sticky Header */}
                <div className="border-b border-border px-5 pb-4 pt-3 sm:pt-4">
                    <div
                        className="mx-auto mb-3 h-1 w-10 touch-none rounded-full bg-muted-foreground/30 sm:hidden"
                        aria-hidden="true"
                        onTouchStart={(event) => {
                            touchStartY.current = event.touches[0]?.clientY ?? null;
                        }}
                        onTouchEnd={(event) => {
                            const startY = touchStartY.current;
                            const endY = event.changedTouches[0]?.clientY;
                            touchStartY.current = null;
                            if (startY !== null && endY !== undefined && endY - startY > 50) {
                                onClose();
                            }
                        }}
                    />
                    <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                            <h2
                                id={titleId}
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
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                {/* Scrollable Body */}
                <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-y-contain px-5 py-4">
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