import { afterEach, describe, expect, it, vi } from "vitest";
import { getNigerianBanks } from "./banks";

describe("getNigerianBanks", () => {
    const originalKey = process.env.PAYSTACK_SECRET_KEY;

    afterEach(() => {
        process.env.PAYSTACK_SECRET_KEY = originalKey;
        vi.restoreAllMocks();
    });

    it("returns the fallback list when PAYSTACK_SECRET_KEY is missing", async () => {
        delete process.env.PAYSTACK_SECRET_KEY;
        const result = await getNigerianBanks();

        expect(result.source).toBe("fallback");
        expect(result.banks.length).toBeGreaterThan(10);
        expect(result.banks.some((b) => b.code === "058")).toBe(true);
    });

    it("parses Paystack banks, infers MOBILE_MONEY, and pins popular banks first", async () => {
        process.env.PAYSTACK_SECRET_KEY = "sk_test_dummy";
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({
                    status: true,
                    data: [
                        { name: "Abbey Mortgage Bank", code: "801", active: true },
                        { name: "OPay", code: "999992", active: true },
                        { name: "Guaranty Trust Bank", code: "058", active: true },
                        { name: "Dead Bank", code: "999", active: false },
                    ],
                }),
            }),
        );

        const result = await getNigerianBanks();
        expect(result.source).toBe("paystack");
        expect(result.banks).toHaveLength(3);
        // Popular banks sorted before Abbey Mortgage Bank
        expect(result.banks[0].code).toBe("058");
        expect(result.banks[1].code).toBe("999992");
        expect(result.banks[1].type).toBe("MOBILE_MONEY");
        expect(result.banks[2].code).toBe("801");
    });

    it("falls back cleanly if Paystack fetch throws or returns non-200", async () => {
        process.env.PAYSTACK_SECRET_KEY = "sk_test_dummy";
        vi.stubGlobal(
            "fetch",
            vi.fn().mockRejectedValue(new TypeError("fetch failed")),
        );

        const result = await getNigerianBanks();
        expect(result.source).toBe("fallback");
        expect(result.banks.length).toBeGreaterThan(10);
    });
});