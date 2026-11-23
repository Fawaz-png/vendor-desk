"use client";

import { useId, useState } from "react";
import { ChevronDown, Lightbulb } from "lucide-react";
import { cn } from "@/shared/lib/utils";

export function QuickTip({
    children,
    className,
    label = "Quick tip",
}: {
    children: React.ReactNode;
    className?: string;
    label?: string;
}) {
    const [open, setOpen] = useState(false);
    const contentId = useId();

    return (
        <div className={cn("text-xs text-muted-foreground", className)}>
            <button
                type="button"
                aria-expanded={open}
                aria-controls={contentId}
                onClick={() => setOpen((value) => !value)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md font-medium text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
                <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                {label}
                <ChevronDown
                    className={cn(
                        "h-3 w-3 transition-transform duration-200",
                        open && "rotate-180",
                    )}
                />
            </button>
            <div
                id={contentId}
                aria-hidden={!open}
                className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                    open
                        ? "grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0",
                )}
            >
                <div className="overflow-hidden">
                    <p className="pt-1.5 leading-relaxed">{children}</p>
                </div>
            </div>
        </div>
    );
}
