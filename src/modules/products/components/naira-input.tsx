"use client";

import { useState } from "react";
import { formatKoboToInput, parseNairaToKobo } from "@/shared/lib/formatters";

type NairaInputProps = {
    id?: string;
    name?: string;
    valueKobo: number | null;
    onChangeKobo: (kobo: number | null) => void;
    placeholder?: string;
    disabled?: boolean;
    allowNegative?: boolean;
    autoFocus?: boolean;
    compact?: boolean;
    "aria-label"?: string;
    className?: string;
};

export function NairaInput({
    id,
    name,
    valueKobo,
    onChangeKobo,
    placeholder = "0",
    disabled = false,
    allowNegative = false,
    autoFocus = false,
    compact = false,
    "aria-label": ariaLabel,
    className = "",
}: NairaInputProps) {
    const [focused, setFocused] = useState(false);
    const [draft, setDraft] = useState(() => formatKoboToInput(valueKobo));

    const displayValue = focused ? draft : formatKoboToInput(valueKobo);

    function handleFocus() {
        setDraft(formatKoboToInput(valueKobo));
        setFocused(true);
    }

    function handleChange(raw: string) {
        const sanitized = allowNegative
            ? raw.replace(/[^0-9.,-]/g, "")
            : raw.replace(/[^0-9.,]/g, "");

        setDraft(sanitized);

        if (!sanitized.trim() || sanitized === "-" || sanitized === ".") {
            onChangeKobo(null);
            return;
        }

        const parsed = parseNairaToKobo(sanitized, { allowNegative });
        if (parsed !== null) {
            onChangeKobo(parsed);
        }
    }

    function handleBlur() {
        setFocused(false);
        setDraft(formatKoboToInput(valueKobo));
    }

    return (
        <div
            className={[
                "relative flex items-center rounded-lg border border-input bg-card transition-colors focus-within:border-foreground/50 focus-within:ring-2 focus-within:ring-ring/20",
                disabled ? "opacity-60 cursor-not-allowed bg-muted/50" : "",
                className,
            ].join(" ")}
        >
            <span
                className={[
                    "select-none font-medium text-muted-foreground",
                    compact ? "pl-2.5 pr-1 text-xs" : "pl-3 pr-1.5 text-sm",
                ].join(" ")}
                aria-hidden="true"
            >
                ₦
            </span>
            <input
                id={id}
                name={name}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                autoFocus={autoFocus}
                disabled={disabled}
                aria-label={ariaLabel}
                placeholder={placeholder}
                value={displayValue}
                onFocus={handleFocus}
                onBlur={handleBlur}
                onChange={(e) => handleChange(e.target.value)}
                className={[
                    "money w-full bg-transparent text-foreground placeholder:text-muted-foreground/60 focus:outline-none",
                    compact ? "py-1.5 pr-2.5 text-xs" : "py-2 pr-3 text-sm",
                ].join(" ")}
            />
        </div>
    );
}