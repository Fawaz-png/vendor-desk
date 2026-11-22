/**
 * Formats integer kobo into clean vendor-friendly Naira.
 * Omits ".00" on whole Naira amounts (e.g. ₦8,500), keeps kobo when non-zero (e.g. ₦8,500.50).
 */
export function formatNairaCompact(kobo: number): string {
    const isNegative = kobo < 0;
    const absKobo = Math.abs(Math.trunc(kobo));
    const naira = Math.floor(absKobo / 100);
    const remKobo = absKobo % 100;

    const formattedNaira = naira.toLocaleString("en-NG");
    const suffix = remKobo > 0 ? `.${String(remKobo).padStart(2, "0")}` : "";
    return `${isNegative ? "-" : ""}₦${formattedNaira}${suffix}`;
}

/**
 * Formats a selling price or price range across variants (e.g. "₦6,000 – ₦12,000").
 */
export function formatPriceRange(minKobo: number, maxKobo: number): string {
    if (minKobo === maxKobo) {
        return formatNairaCompact(minKobo);
    }
    return `${formatNairaCompact(minKobo)} – ${formatNairaCompact(maxKobo)}`;
}

/**
 * Parses a user-typed Naira string (e.g. "₦8,500.50", "8500") into exact integer kobo
 * without floating-point arithmetic. Returns null for empty or invalid input.
 */
export function parseNairaToKobo(
    raw: string,
    options: { allowNegative?: boolean } = {},
): number | null {
    const cleaned = raw.replace(/[₦,\s]/g, "").trim();
    if (!cleaned) return null;

    const pattern = options.allowNegative
        ? /^-?\d+(\.\d{0,2})?$/
        : /^\d+(\.\d{0,2})?$/;

    if (!pattern.test(cleaned)) {
        return null;
    }

    const isNegative = cleaned.startsWith("-");
    const unsigned = isNegative ? cleaned.slice(1) : cleaned;
    const [nairaPart = "0", koboPart = ""] = unsigned.split(".");

    const nairaInt = Number.parseInt(nairaPart, 10);
    const koboInt = Number.parseInt(koboPart.padEnd(2, "0"), 10);

    if (!Number.isSafeInteger(nairaInt) || !Number.isSafeInteger(koboInt)) {
        return null;
    }

    const total = nairaInt * 100 + koboInt;
    if (!Number.isSafeInteger(total)) {
        return null;
    }

    return isNegative ? -total : total;
}

/**
 * Converts integer kobo into a clean numeric input value (e.g. 850000 -> "8500", 850050 -> "8500.50").
 */
export function formatKoboToInput(kobo: number | null | undefined): string {
    if (kobo === null || kobo === undefined) return "";
    const isNegative = kobo < 0;
    const absKobo = Math.abs(Math.trunc(kobo));
    const naira = Math.floor(absKobo / 100);
    const remKobo = absKobo % 100;
    const suffix = remKobo > 0 ? `.${String(remKobo).padStart(2, "0")}` : "";
    return `${isNegative ? "-" : ""}${naira}${suffix}`;
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and escapes RFC 4180 CSV cells.
 */
export function sanitizeCsvCell(value: unknown): string {
    if (value === null || value === undefined) return "";
    let text = String(value);

    if (/^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }

    if (/[",\r\n]/.test(text)) {
        return `"${text.replace(/"/g, '""')}"`;
    }

    return text;
}

/**
 * Builds a UTF-8 BOM CSV string so Excel on Windows renders ₦ cleanly.
 */
export function buildCsvContent(
    headers: string[],
    rows: Array<Array<unknown>>,
): string {
    const headerLine = headers.map(sanitizeCsvCell).join(",");
    const dataLines = rows.map((row) => row.map(sanitizeCsvCell).join(","));
    return `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
}

/**
 * Triggers a client-side CSV download.
 */
export function downloadCsv(filename: string, csvContent: string): void {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
}

export type WhatsAppProductInput = {
    name: string;
    description?: string | null;
    unit?: string | null;
    isSimpleProduct: boolean;
    variants: Array<{
        label: string;
        isActive: boolean;
        sellingPriceKobo: number;
        compareAtPriceKobo?: number | null;
        trackStock: boolean;
        availableQuantity: number;
        priceTiers?: Array<{
            minQty: number;
            unitPriceKobo: number;
            label?: string | null;
        }>;
    }>;
};

/**
 * Formats a clean, natural WhatsApp / Instagram DM snippet for a vendor to paste directly to a buyer.
 * Never includes cost prices or internal IDs.
 */
export function buildWhatsAppProductText(product: WhatsAppProductInput): string {
    const activeVariants = product.variants.filter((v) => v.isActive);
    const lines: string[] = [`*${product.name}*`];

    if (product.description?.trim()) {
        lines.push(product.description.trim());
    }

    if (product.isSimpleProduct && activeVariants[0]) {
        const v = activeVariants[0];
        const promo =
            v.compareAtPriceKobo && v.compareAtPriceKobo > v.sellingPriceKobo
                ? ` ~(was ${formatNairaCompact(v.compareAtPriceKobo)})~`
                : "";
        const unitSuffix = product.unit ? ` per ${product.unit}` : "";
        lines.push(
            `Price: ${formatNairaCompact(v.sellingPriceKobo)}${unitSuffix}${promo}`,
        );

        if (v.trackStock) {
            lines.push(
                v.availableQuantity > 0
                    ? `Status: Available (${v.availableQuantity} in stock)`
                    : "Status: Currently sold out",
            );
        }

        if (v.priceTiers && v.priceTiers.length > 0) {
            lines.push("Bulk prices:");
            for (const tier of v.priceTiers) {
                const tag = tier.label ? ` (${tier.label})` : "";
                lines.push(
                    `• Buy ${tier.minQty}+: ${formatNairaCompact(tier.unitPriceKobo)} each${tag}`,
                );
            }
        }
    } else if (activeVariants.length > 0) {
        lines.push("Options:");
        for (const v of activeVariants) {
            const stockTag = !v.trackStock
                ? ""
                : v.availableQuantity > 0
                    ? ` — ${v.availableQuantity} left`
                    : " — Sold out";
            lines.push(
                `• ${v.label}: ${formatNairaCompact(v.sellingPriceKobo)}${stockTag}`,
            );
        }
    }

    return lines.join("\n");
}

/**
 * Safely extracts a readable error message from a failed Server Action result.
 */
export function getActionErrorMessage(
    result: unknown,
    fallback = "Something went wrong. Please try again.",
): string {
    if (!result || typeof result !== "object") return fallback;
    const record = result as Record<string, unknown>;
    if (typeof record.error === "string" && record.error.trim()) {
        return record.error;
    }
    if (
        record.error &&
        typeof record.error === "object" &&
        "message" in record.error &&
        typeof (record.error as { message?: unknown }).message === "string"
    ) {
        return (record.error as { message: string }).message;
    }
    if (typeof record.message === "string" && record.message.trim()) {
        return record.message;
    }
    return fallback;
}