"use client";

import type { ChangeEvent } from "react";
import { MAX_DATABASE_INTEGER } from "@/shared/lib/numeric-validators";

type QuantityInputProps = {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    min?: number;
    max?: number;
    disabled?: boolean;
    placeholder?: string;
    "aria-label"?: string;
    className?: string;
};

export function QuantityInput({
    id,
    value,
    onChange,
    min = 0,
    max = MAX_DATABASE_INTEGER,
    disabled = false,
    placeholder,
    "aria-label": ariaLabel,
    className = "",
}: QuantityInputProps) {
    const parsed = value === "" ? null : Number(value);
    const invalid =
        parsed !== null &&
        (!Number.isSafeInteger(parsed) || parsed < min || parsed > max);

    function handleChange(event: ChangeEvent<HTMLInputElement>) {
        onChange(event.currentTarget.value.replace(/\D/g, "").slice(0, 10));
    }

    return (
        <input
            id={id}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={10}
            value={value}
            onChange={handleChange}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={ariaLabel}
            aria-invalid={invalid || undefined}
            title={invalid ? `Enter a quantity from ${min.toLocaleString("en-NG")} to ${max.toLocaleString("en-NG")}.` : undefined}
            className={className}
        />
    );
}
