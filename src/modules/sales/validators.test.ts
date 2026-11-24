import { describe, expect, it } from "vitest";
import {
    calculateLineTotalKobo,
    calculateOrderTotals,
    canTransitionFulfillment,
    derivePaymentStatus,
    formatOrderCode,
    normalizeCustomerPhone,
    normalizeInstagramHandle,
    resolveTieredUnitPriceKobo,
} from "./constants";
import {
    cancelOrderSchema,
    createOrderSchema,
    recordOrderPaymentSchema,
    upsertCustomerSchema,
} from "./validators";

const VALID_UUID = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";

describe("sales constants & pure math", () => {
    it("formats order codes cleanly", () => {
        expect(formatOrderCode("ord", 1001)).toBe("ORD-1001");
        expect(formatOrderCode("  vd ", 42)).toBe("VD-42");
        expect(formatOrderCode("   ", 1)).toBe("ORD-1");
    });

    it("calculates line and order totals in kobo", () => {
        const line1 = calculateLineTotalKobo(2, 500_000, 50_000); // 950,000
        const line2 = calculateLineTotalKobo(1, 300_000); // 300,000
        expect(line1).toBe(950_000);

        const totals = calculateOrderTotals({
            lineTotalsKobo: [line1, line2],
            discountKobo: 100_000,
            taxKobo: 0,
            deliveryFeeKobo: 250_000,
        });

        expect(totals).toEqual({
            subtotalKobo: 1_250_000,
            discountKobo: 100_000,
            taxKobo: 0,
            deliveryFeeKobo: 250_000,
            totalKobo: 1_400_000,
        });
    });

    it("derives payment statuses across unpaid, part-paid, paid, and refunded states", () => {
        expect(derivePaymentStatus(100_000, 0)).toBe("UNPAID");
        expect(derivePaymentStatus(100_000, 40_000)).toBe("PART_PAID");
        expect(derivePaymentStatus(100_000, 100_000)).toBe("PAID");
        expect(derivePaymentStatus(0, 0)).toBe("PAID");
        expect(derivePaymentStatus(100_000, 100_000, 30_000)).toBe("PART_REFUNDED");
        expect(derivePaymentStatus(100_000, 100_000, 100_000)).toBe("REFUNDED");
    });

    it("picks the highest qualifying bulk tier price", () => {
        const tiers = [
            { minQty: 3, unitPriceKobo: 900_000 },
            { minQty: 10, unitPriceKobo: 750_000 },
        ];
        expect(resolveTieredUnitPriceKobo(1_000_000, 2, tiers)).toBe(1_000_000);
        expect(resolveTieredUnitPriceKobo(1_000_000, 3, tiers)).toBe(900_000);
        expect(resolveTieredUnitPriceKobo(1_000_000, 12, tiers)).toBe(750_000);
    });

    it("enforces legal fulfillment transitions", () => {
        expect(canTransitionFulfillment("UNFULFILLED", "DISPATCHED")).toBe(true);
        expect(canTransitionFulfillment("UNFULFILLED", "COMPLETED")).toBe(true);
        expect(canTransitionFulfillment("DISPATCHED", "COMPLETED")).toBe(true);
        expect(canTransitionFulfillment("COMPLETED", "DISPATCHED")).toBe(false);
        expect(canTransitionFulfillment("CANCELLED", "COMPLETED")).toBe(false);
    });

    it("normalizes phone numbers and Instagram handles safely", () => {
        expect(normalizeCustomerPhone(" 0803 123 4567 ")).toBe("08031234567");
        expect(normalizeCustomerPhone("   ")).toBeNull();
        expect(normalizeInstagramHandle(" @@Ada_Styles ")).toBe("ada_styles");
        expect(normalizeInstagramHandle("")).toBeNull();
    });
});

describe("sales validators", () => {
    it("converts blank optional customer fields to null", () => {
        const parsed = upsertCustomerSchema.parse({
            name: "  Tunde  ",
            phone: "   ",
            instagramHandle: "",
            email: "",
            defaultAddress: " ",
            notes: "",
        });

        expect(parsed).toEqual({
            name: "Tunde",
            phone: null,
            instagramHandle: null,
            email: null,
            defaultAddress: null,
            notes: null,
        });
    });

    it("requires either customerId or inline customer (never both or neither)", () => {
        const missingBoth = createOrderSchema.safeParse({
            items: [{ variantId: VALID_UUID, quantity: 1 }],
        });
        expect(missingBoth.success).toBe(false);

        const bothProvided = createOrderSchema.safeParse({
            customerId: VALID_UUID,
            customer: { name: "Ada" },
            items: [{ variantId: VALID_UUID_2, quantity: 1 }],
        });
        expect(bothProvided.success).toBe(false);
    });

    it("requires customName and unitPriceKobo for custom one-off items", () => {
        const invalidCustom = createOrderSchema.safeParse({
            customer: { name: "Ada" },
            items: [{ quantity: 1 }],
        });
        expect(invalidCustom.success).toBe(false);

        const validCustom = createOrderSchema.safeParse({
            customer: { name: "Ada" },
            items: [
                {
                    customName: "Custom gift wrap",
                    quantity: 2,
                    unitPriceKobo: 150_000,
                },
            ],
        });
        expect(validCustom.success).toBe(true);
    });

    it("rejects line discounts larger than line subtotal", () => {
        const result = createOrderSchema.safeParse({
            customer: { name: "Ada" },
            items: [
                {
                    variantId: VALID_UUID,
                    quantity: 1,
                    unitPriceKobo: 500_000,
                    discountKobo: 600_000,
                },
            ],
        });
        expect(result.success).toBe(false);
    });

    it("rejects non-positive payments and empty cancel reasons", () => {
        expect(
            recordOrderPaymentSchema.safeParse({
                orderId: VALID_UUID,
                accountId: VALID_UUID_2,
                amountKobo: 0,
                paymentMethod: "BANK_TRANSFER",
            }).success,
        ).toBe(false);

        expect(
            cancelOrderSchema.safeParse({
                orderId: VALID_UUID,
                cancelReason: " ",
            }).success,
        ).toBe(false);
    });
});