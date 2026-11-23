import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createWorkspaceSchema } from "./validators";

describe("createWorkspaceSchema", () => {
    it("accepts a valid online-only workspace without bank details", () => {
        const res = createWorkspaceSchema.safeParse({
            businessName: "Kayel Cosmetics",
            slug: "kayel-cosmetics",
            orderPrefix: "kyl",
            selectedChannels: ["WhatsApp", "Instagram"],
            openingBalanceNaira: 0,
        });

        expect(res.success).toBe(true);
        if (res.success) {
            expect(res.data.orderPrefix).toBe("KYL");
        }
    });

    it("rejects selecting a bank without a 10-digit account number", () => {
        const res = createWorkspaceSchema.safeParse({
            businessName: "Kayel Cosmetics",
            slug: "kayel-cosmetics",
            bankName: "Guaranty Trust Bank",
            accountNumber: "012345",
            openingBalanceNaira: 0,
        });

        expect(res.success).toBe(false);
        if (!res.success) {
            expect(z.flattenError(res.error).fieldErrors.accountNumber).toBeDefined();
        }
    });

    it("rejects an account number without a selected bank", () => {
        const res = createWorkspaceSchema.safeParse({
            businessName: "Kayel Cosmetics",
            slug: "kayel-cosmetics",
            accountNumber: "0123456789",
            openingBalanceNaira: 0,
        });

        expect(res.success).toBe(false);
        if (!res.success) {
            expect(z.flattenError(res.error).fieldErrors.bankName).toBeDefined();
        }
    });

    it("rejects negative opening balances", () => {
        const res = createWorkspaceSchema.safeParse({
            businessName: "Kayel Cosmetics",
            slug: "kayel-cosmetics",
            openingBalanceNaira: -500,
        });

        expect(res.success).toBe(false);
    });

    it("rejects duplicate sales channels", () => {
        const res = createWorkspaceSchema.safeParse({
            businessName: "Kayel Cosmetics",
            slug: "kayel-cosmetics",
            selectedChannels: ["WhatsApp", "WhatsApp"],
            openingBalanceNaira: 0,
        });

        expect(res.success).toBe(false);
    });
});
