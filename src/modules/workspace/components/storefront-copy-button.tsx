"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { markStorefrontShared } from "../lib/getting-started-progress";

export function StorefrontCopyButton({
    url,
    workspaceId,
}: {
    url: string;
    workspaceId: string;
}) {
    const [copied, setCopied] = useState(false);

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(url);
            markStorefrontShared(workspaceId);
            setCopied(true);
            toast.success("Storefront link copied");
            setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error("Could not copy link");
        }
    }

    return (
        <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
            {copied ? (
                <>
                    <Check className="h-3.5 w-3.5 text-success" />
                    Copied
                </>
            ) : (
                <>
                    <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                    Copy
                </>
            )}
        </button>
    );
}