/**
 * Converts a Naira value (e.g. 1500.50 or "1500.50") into integer Kobo (150050).
 * Always uses Math.round() to neutralize JS floating-point drift
 * (e.g., 19.99 * 100 === 1998.9999999999998 in IEEE-754).
 */
export function nairaToKobo(naira: number | string): number {
    const parsed = typeof naira === "string" ? Number(naira.replace(/,/g, "").trim()) : naira;
    if (!Number.isFinite(parsed)) {
        throw new Error("Invalid monetary amount.");
    }
    const kobo = Math.round(parsed * 100);
    if (!Number.isSafeInteger(kobo)) {
        throw new Error("Monetary amount is outside the supported range.");
    }
    return kobo;
}

/**
 * Converts integer Kobo back into a decimal Naira number.
 */
export function koboToNaira(kobo: number): number {
    return kobo / 100;
}

/**
 * Formats Kobo for UI display: 1250050 -> "₦12,500.50"
 */
export function formatNaira(kobo: number): string {
    return new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(kobo / 100);
}