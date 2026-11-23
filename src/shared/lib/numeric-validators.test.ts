import { describe, expect, it } from "vitest";
import {
    MAX_DATABASE_INTEGER,
    MAX_SAFE_KOBO,
    nonNegativeKoboSchema,
    positiveQuantitySchema,
    quantitySchema,
    safeIntegerSchema,
} from "./numeric-validators";

describe("numeric validators", () => {
    it("accepts only safe integers for financial values", () => {
        expect(safeIntegerSchema.safeParse(Number.MAX_SAFE_INTEGER).success).toBe(
            true,
        );
        expect(safeIntegerSchema.safeParse(Number.MAX_SAFE_INTEGER + 1).success).toBe(
            false,
        );
        expect(nonNegativeKoboSchema.safeParse(MAX_SAFE_KOBO).success).toBe(true);
        expect(nonNegativeKoboSchema.safeParse(-1).success).toBe(false);
    });

    it("keeps quantities within the database integer range", () => {
        expect(quantitySchema.safeParse(MAX_DATABASE_INTEGER).success).toBe(true);
        expect(quantitySchema.safeParse(MAX_DATABASE_INTEGER + 1).success).toBe(
            false,
        );
        expect(quantitySchema.safeParse(1.5).success).toBe(false);
        expect(positiveQuantitySchema.safeParse(0).success).toBe(false);
    });
});
