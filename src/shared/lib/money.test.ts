import { describe, expect, it } from "vitest";
import { formatNaira, nairaToKobo } from "./money";

describe("money utilities", () => {
    it("converts whole and decimal Naira amounts to exact integer Kobo", () => {
        expect(nairaToKobo(0)).toBe(0);
        expect(nairaToKobo(100)).toBe(10000);
        // Classic JS floating-point trap: 19.99 * 100 === 1998.9999999999998
        expect(nairaToKobo(19.99)).toBe(1999);
        expect(nairaToKobo(150000.5)).toBe(15000050);
    });

    it("formats Kobo integers as readable Naira strings", () => {
        expect(formatNaira(0)).toBe("₦0.00");
        expect(formatNaira(10000000)).toBe("₦100,000.00");
        expect(formatNaira(1999)).toBe("₦19.99");
    });
}); 