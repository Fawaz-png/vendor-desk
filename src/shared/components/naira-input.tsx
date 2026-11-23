"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { formatKoboToInput, parseNairaToKobo } from "@/shared/lib/formatters";

function formatDraft(raw: string, allowNegative: boolean): string {
    const sanitized = allowNegative
        ? raw.replace(/[^0-9.,-]/g, "")
        : raw.replace(/[^0-9.,]/g, "");
    const negative = allowNegative && sanitized.startsWith("-");
    const normalized = sanitized.replace(/-/g, "");
    const decimalAt = normalized.indexOf(".");
    const hasDecimal = decimalAt >= 0;
    const integerPart = (hasDecimal ? normalized.slice(0, decimalAt) : normalized)
        .replace(/[,.]/g, "");
    const fractionPart = hasDecimal
        ? normalized.slice(decimalAt + 1).replace(/[,.]/g, "").slice(0, 2)
        : "";
    const grouped = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${negative ? "-" : ""}${grouped}${hasDecimal ? `.${fractionPart}` : ""}`;
}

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
    const inputRef = useRef<HTMLInputElement | null>(null);
    const [focused, setFocused] = useState(false);
    const [draft, setDraft] = useState(() =>
        formatDraft(formatKoboToInput(valueKobo), allowNegative),
    );

    const displayValue = focused
        ? draft
        : formatDraft(formatKoboToInput(valueKobo), allowNegative);

    function handleFocus() {
        setDraft(formatDraft(formatKoboToInput(valueKobo), allowNegative));
        setFocused(true);
    }

    function handleChange(event: ChangeEvent<HTMLInputElement>) {
        const { value: raw, selectionStart } = event.currentTarget;
        const formatted = formatDraft(raw, allowNegative);
        const caret = selectionStart ?? raw.length;
        const logicalCaret =
            caret - (raw.slice(0, caret).match(/,/g)?.length ?? 0);
        setDraft(formatted);

        requestAnimationFrame(() => {
            const input = inputRef.current;
            if (!input) return;
            let position = 0;
            let logicalIndex = 0;
            while (position < formatted.length && logicalIndex < logicalCaret) {
                if (formatted[position] !== ",") logicalIndex += 1;
                position += 1;
            }
            input.setSelectionRange(position, position);
        });

        const sanitized = formatted;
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
        setDraft(formatDraft(formatKoboToInput(valueKobo), allowNegative));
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
                ref={inputRef}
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
                onChange={handleChange}
                className={[
                    "money w-full bg-transparent text-foreground placeholder:text-muted-foreground/60 focus:outline-none",
                    compact ? "py-1.5 pr-2.5 text-xs" : "py-2 pr-3 text-sm",
                ].join(" ")}
            />
        </div>
    );
}