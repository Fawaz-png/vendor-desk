"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import {
    buildWhatsAppProductText,
    type WhatsAppProductInput,
} from "@/shared/lib/formatters";

type WhatsAppCopyButtonProps = {
    product: WhatsAppProductInput;
    variant?: "icon" | "button";
    className?: string;
};

export function WhatsAppCopyButton({
    product,
    variant = "button",
    className = "",
}: WhatsAppCopyButtonProps) {
    const [copied, setCopied] = useState(false);

    async function handleCopy(e: React.MouseEvent) {
        e.stopPropagation();
        const text = buildWhatsAppProductText(product);
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            toast.success("Copied for WhatsApp / DM");
            setTimeout(() => setCopied(false), 1800);
        } catch {
            toast.error("Could not copy to clipboard.");
        }
    }

    if (variant === "icon") {
        return (
            <button
                type="button"
                onClick={handleCopy}
                title="Copy price & details for WhatsApp"
                aria-label={`Copy ${product.name} for WhatsApp`}
                className={[
                    "inline-flex items-center justify-center rounded-lg border border-border bg-card p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                    className,
                ].join(" ")}
            >
                {copied ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                    <Copy className="h-3.5 w-3.5" />
                )}
            </button>
        );
    }

    return (
        <button
            type="button"
            onClick={handleCopy}
            className={[
                "inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary",
                className,
            ].join(" ")}
        >
            {copied ? (
                <>
                    <Check className="h-3.5 w-3.5 text-success" />
                    Copied
                </>
            ) : (
                <>
                    <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                    Copy for WhatsApp
                </>
            )}
        </button>
    );
}