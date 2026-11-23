import { allocateWaybillFee } from "./wac";
import { describe, expect, it } from "vitest";
import {
    calculateBatchRestockCost,
    calculateUnitMargin,
    calculateWeightedAverageCost,
} from "./wac";

describe("calculateBatchRestockCost", () => {
    it("calculates exact landed cost in UNIT_COST mode with waybill spread across units", () => {
        // 20 dresses @ ₦10,000 + ₦20,000 waybill = ₦220,000 total -> ₦11,000/unit
        const result = calculateBatchRestockCost({
            quantity: 20,
            costInputMode: "UNIT_COST",
            amountKobo: 1_000_000,
            waybillFeeKobo: 200_000 * 10, // ₦20,000 = 2,000,000 kobo
        });

        expect(result).toEqual({
            goodsCostKobo: 20_000_000,
            waybillFeeKobo: 2_000_000,
            totalLandedCostKobo: 22_000_000,
            incomingUnitCostKobo: 1_100_000,
        });
    });

    it("keeps totalLandedCostKobo exact while rounding per-unit cost (prevents 1-kobo bank drift)", () => {
        // ₦10,000 (1,000,000 kobo) for 3 units -> unit cost rounds to 333,333 kobo
        // Bank debit MUST stay 1,000,000 kobo, NOT 999,999 kobo
        const result = calculateBatchRestockCost({
            quantity: 3,
            costInputMode: "BATCH_TOTAL",
            amountKobo: 1_000_000,
            waybillFeeKobo: 0,
        });

        expect(result.totalLandedCostKobo).toBe(1_000_000);
        expect(result.incomingUnitCostKobo).toBe(333_333);
    });

    it("rejects non-positive quantity or negative amounts", () => {
        expect(() =>
            calculateBatchRestockCost({
                quantity: 0,
                costInputMode: "UNIT_COST",
                amountKobo: 100_000,
            }),
        ).toThrow("quantity must be a positive integer");

        expect(() =>
            calculateBatchRestockCost({
                quantity: 5,
                costInputMode: "BATCH_TOTAL",
                amountKobo: 100_000,
                waybillFeeKobo: -50,
            }),
        ).toThrow("waybillFeeKobo must be a non-negative integer");
    });

    it("rejects multiplication overflow before returning restock totals", () => {
        expect(() =>
            calculateBatchRestockCost({
                quantity: 2_147_483_647,
                costInputMode: "UNIT_COST",
                amountKobo: Number.MAX_SAFE_INTEGER,
            }),
        ).toThrow("Restock cost is outside the supported range");
    });
});

describe("calculateWeightedAverageCost", () => {
    it("blends existing stock and restock into an exact weighted average", () => {
        // 10 units @ ₦2,500 + 20 units @ ₦3,100 = ₦87,000 / 30 = ₦2,900
        const result = calculateWeightedAverageCost({
            currentQty: 10,
            currentUnitCostKobo: 250_000,
            addedQty: 20,
            incomingUnitCostKobo: 310_000,
        });

        expect(result).toEqual({
            newQty: 30,
            newUnitCostKobo: 290_000,
            restockTotalCostKobo: 6_200_000,
            inventoryValueKobo: 8_700_000,
        });
    });

    it("initializes WAC cleanly when prior cost was unknown (null) instead of treating old stock as ₦0", () => {
        // 10 existing units with unknown cost + 10 restocked @ ₦3,000 -> WAC = ₦3,000 (not ₦1,500)
        const result = calculateWeightedAverageCost({
            currentQty: 10,
            currentUnitCostKobo: null,
            addedQty: 10,
            incomingUnitCostKobo: 300_000,
        });

        expect(result.newQty).toBe(20);
        expect(result.newUnitCostKobo).toBe(300_000);
        expect(result.inventoryValueKobo).toBe(6_000_000);
    });

    it("resets WAC to incoming cost when current stock is zero or negative (oversold)", () => {
        const fromZero = calculateWeightedAverageCost({
            currentQty: 0,
            currentUnitCostKobo: 250_000,
            addedQty: 5,
            incomingUnitCostKobo: 320_000,
        });
        expect(fromZero.newQty).toBe(5);
        expect(fromZero.newUnitCostKobo).toBe(320_000);

        const fromNegative = calculateWeightedAverageCost({
            currentQty: -2,
            currentUnitCostKobo: 250_000,
            addedQty: 10,
            incomingUnitCostKobo: 300_000,
        });
        expect(fromNegative.newQty).toBe(8);
        expect(fromNegative.newUnitCostKobo).toBe(300_000);
        expect(fromNegative.inventoryValueKobo).toBe(2_400_000);
    });

    it("handles zero-cost restocks (e.g. supplier bonus units)", () => {
        const result = calculateWeightedAverageCost({
            currentQty: 10,
            currentUnitCostKobo: 100_000,
            addedQty: 10,
            incomingUnitCostKobo: 0,
        });

        expect(result.newQty).toBe(20);
        expect(result.newUnitCostKobo).toBe(50_000);
    });
});

describe("calculateUnitMargin", () => {
    it("returns null when cost price is unknown (prevents fake 100% margin)", () => {
        expect(calculateUnitMargin(500_000, null)).toBeNull();
    });

    it("computes profit and gross margin percentage when cost is known", () => {
        expect(calculateUnitMargin(500_000, 290_000)).toEqual({
            profitKobo: 210_000,
            marginPercent: 42,
        });
    });

    it("returns 0% margin when selling price is zero", () => {
        expect(calculateUnitMargin(0, 100_000)).toEqual({
            profitKobo: -100_000,
            marginPercent: 0,
        });
    });
});

describe("allocateWaybillFee", () => {
    it("splits waybill proportionally by goods cost to the exact kobo", () => {
        // Line A: ₦20,000, Line B: ₦80,000 -> 20% / 80% of ₦15,000 waybill = ₦3,000 / ₦12,000
        const shares = allocateWaybillFee(
            [
                { goodsCostKobo: 2_000_000, quantity: 10 },
                { goodsCostKobo: 8_000_000, quantity: 4 },
            ],
            1_500_000,
        );

        expect(shares).toEqual([300_000, 1_200_000]);
    });

    it("distributes indivisible kobo remainders without drift (Largest Remainder)", () => {
        // 100 kobo split across 3 equal lines -> [34, 33, 33], sum === 100
        const shares = allocateWaybillFee(
            [
                { goodsCostKobo: 100_000, quantity: 1 },
                { goodsCostKobo: 100_000, quantity: 1 },
                { goodsCostKobo: 100_000, quantity: 1 },
            ],
            100,
        );

        expect(shares).toEqual([34, 33, 33]);
        expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    });

    it("falls back to quantity allocation when all goods are ₦0 bonus stock", () => {
        // 2 units + 8 units sharing ₦1,000 waybill -> ₦200 / ₦800
        const shares = allocateWaybillFee(
            [
                { goodsCostKobo: 0, quantity: 2 },
                { goodsCostKobo: 0, quantity: 8 },
            ],
            100_000,
        );

        expect(shares).toEqual([20_000, 80_000]);
    });

    it("handles large wholesale figures without 53-bit JS integer overflow", () => {
        // ₦50,000,000 goods + ₦250,000 waybill (product > Number.MAX_SAFE_INTEGER)
        const shares = allocateWaybillFee(
            [
                { goodsCostKobo: 2_500_000_000, quantity: 500 },
                { goodsCostKobo: 2_500_000_000, quantity: 500 },
            ],
            25_000_000,
        );

        expect(shares).toEqual([12_500_000, 12_500_000]);
    });
});