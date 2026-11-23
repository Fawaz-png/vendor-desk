export type BatchRestockCostInput = {
    quantity: number;
    costInputMode: "UNIT_COST" | "BATCH_TOTAL";
    amountKobo: number;
    waybillFeeKobo?: number;
};

export type BatchRestockCostResult = {
    goodsCostKobo: number;
    waybillFeeKobo: number;
    /** Exact total to debit from bank / record on supplier bill (never rounded). */
    totalLandedCostKobo: number;
    /** Rounded per-unit landed cost used for WAC calculation. */
    incomingUnitCostKobo: number;
};

export function calculateBatchRestockCost(
    input: BatchRestockCostInput,
): BatchRestockCostResult {
    const { quantity, costInputMode, amountKobo, waybillFeeKobo = 0 } = input;

    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new Error("quantity must be a positive integer");
    }
    if (!Number.isSafeInteger(amountKobo) || amountKobo < 0) {
        throw new Error("amountKobo must be a non-negative integer");
    }
    if (!Number.isSafeInteger(waybillFeeKobo) || waybillFeeKobo < 0) {
        throw new Error("waybillFeeKobo must be a non-negative integer");
    }

    const goodsCostKobo =
        costInputMode === "UNIT_COST" ? quantity * amountKobo : amountKobo;
    const totalLandedCostKobo = goodsCostKobo + waybillFeeKobo;
    if (
        !Number.isSafeInteger(goodsCostKobo) ||
        !Number.isSafeInteger(totalLandedCostKobo)
    ) {
        throw new Error("Restock cost is outside the supported range");
    }
    const incomingUnitCostKobo = Math.round(totalLandedCostKobo / quantity);

    return {
        goodsCostKobo,
        waybillFeeKobo,
        totalLandedCostKobo,
        incomingUnitCostKobo,
    };
}

export type WacInput = {
    currentQty: number;
    /** null means cost was never set for existing stock. */
    currentUnitCostKobo: number | null;
    addedQty: number;
    incomingUnitCostKobo: number;
};

export type WacResult = {
    newQty: number;
    newUnitCostKobo: number;
    restockTotalCostKobo: number;
    inventoryValueKobo: number;
};

/**
 * Calculates updated quantity and Weighted Average Cost (in integer Kobo)
 * when new stock is received.
 *
 * Rules:
 * - If currentQty <= 0, old cost has no remaining units backing it -> reset to incomingUnitCostKobo.
 * - If currentUnitCostKobo === null (cost was unknown), do NOT treat old units as ₦0;
 *   initialize WAC cleanly to incomingUnitCostKobo.
 */
export function calculateWeightedAverageCost(input: WacInput): WacResult {
    const { currentQty, currentUnitCostKobo, addedQty, incomingUnitCostKobo } =
        input;

    if (!Number.isSafeInteger(currentQty)) {
        throw new Error("currentQty must be an integer");
    }
    if (!Number.isSafeInteger(addedQty) || addedQty <= 0) {
        throw new Error("addedQty must be a positive integer");
    }
    if (
        currentUnitCostKobo !== null &&
        (!Number.isSafeInteger(currentUnitCostKobo) || currentUnitCostKobo < 0)
    ) {
        throw new Error(
            "currentUnitCostKobo must be null or a non-negative integer",
        );
    }
    if (!Number.isSafeInteger(incomingUnitCostKobo) || incomingUnitCostKobo < 0) {
        throw new Error("incomingUnitCostKobo must be a non-negative integer");
    }

    const newQty = currentQty + addedQty;
    const restockTotalCostKobo = addedQty * incomingUnitCostKobo;
    if (
        !Number.isSafeInteger(newQty) ||
        newQty > 2_147_483_647 ||
        !Number.isSafeInteger(restockTotalCostKobo)
    ) {
        throw new Error("Updated inventory is outside the supported range");
    }

    if (currentQty <= 0 || currentUnitCostKobo === null) {
        const inventoryValueKobo =
            Math.max(0, newQty) * incomingUnitCostKobo;
        if (!Number.isSafeInteger(inventoryValueKobo)) {
            throw new Error("Inventory value is outside the supported range");
        }
        return {
            newQty,
            newUnitCostKobo: incomingUnitCostKobo,
            restockTotalCostKobo,
            inventoryValueKobo,
        };
    }

    const existingValueKobo = currentQty * currentUnitCostKobo;
    const combinedValueKobo = existingValueKobo + restockTotalCostKobo;
    if (
        !Number.isSafeInteger(existingValueKobo) ||
        !Number.isSafeInteger(combinedValueKobo)
    ) {
        throw new Error("Inventory value is outside the supported range");
    }
    const newUnitCostKobo = Math.round(combinedValueKobo / newQty);
    const inventoryValueKobo = newQty * newUnitCostKobo;
    if (!Number.isSafeInteger(inventoryValueKobo)) {
        throw new Error("Inventory value is outside the supported range");
    }

    return {
        newQty,
        newUnitCostKobo,
        restockTotalCostKobo,
        inventoryValueKobo,
    };
}

/**
 * Returns gross profit in Kobo and gross margin percentage (1 decimal place),
 * or null if costPriceKobo is not set.
 */
export function calculateUnitMargin(
    sellingPriceKobo: number,
    costPriceKobo: number | null,
): { profitKobo: number; marginPercent: number } | null {
    if (costPriceKobo === null) {
        return null;
    }
    const profitKobo = sellingPriceKobo - costPriceKobo;
    if (sellingPriceKobo <= 0) {
        return { profitKobo, marginPercent: 0 };
    }
    const marginPercent =
        Math.round((profitKobo / sellingPriceKobo) * 1000) / 10;
    return { profitKobo, marginPercent };
}

export interface WaybillAllocationLine {
    goodsCostKobo: number;
    quantity: number;
}

/**
 * Splits a shared waybill/transport fee across multiple restock lines to the exact kobo
 * using BigInt arithmetic and the Largest Remainder Method (zero float drift, zero overflow).
 *
 * Allocates proportionally by goodsCostKobo; falls back to quantity if all goods are ₦0 (bonus stock).
 */
export function allocateWaybillFee(
    lines: WaybillAllocationLine[],
    totalWaybillFeeKobo: number,
): number[] {
    if (!Number.isSafeInteger(totalWaybillFeeKobo) || totalWaybillFeeKobo < 0) {
        throw new Error("totalWaybillFeeKobo must be a non-negative integer");
    }
    if (lines.length === 0) {
        return [];
    }

    for (const line of lines) {
        if (!Number.isSafeInteger(line.goodsCostKobo) || line.goodsCostKobo < 0) {
            throw new Error("goodsCostKobo must be a non-negative integer");
        }
        if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
            throw new Error("quantity must be a positive integer");
        }
    }

    if (totalWaybillFeeKobo === 0) {
        return lines.map(() => 0);
    }

    const totalGoodsCost = lines.reduce(
        (sum, l) => sum + BigInt(l.goodsCostKobo),
        BigInt(0),
    );
    const useGoodsCost = totalGoodsCost > BigInt(0);
    const totalWeight = useGoodsCost
        ? totalGoodsCost
        : lines.reduce((sum, l) => sum + BigInt(l.quantity), BigInt(0));

    const feeBig = BigInt(totalWaybillFeeKobo);

    const raw = lines.map((line, index) => {
        const weight = BigInt(useGoodsCost ? line.goodsCostKobo : line.quantity);
        const numerator = weight * feeBig;
        return {
            index,
            weight,
            floorShare: Number(numerator / totalWeight),
            remainder: numerator % totalWeight,
        };
    });

    const allocatedSum = raw.reduce((sum, item) => sum + item.floorShare, 0);
    const leftover = totalWaybillFeeKobo - allocatedSum;

    // Distribute leftover kobo to lines with the highest exact remainders
    const ranked = [...raw].sort((a, b) => {
        if (b.remainder !== a.remainder) {
            return b.remainder > a.remainder ? 1 : -1;
        }
        if (b.weight !== a.weight) {
            return b.weight > a.weight ? 1 : -1;
        }
        return a.index - b.index;
    });

    const result = raw.map((item) => item.floorShare);
    for (let i = 0; i < leftover; i++) {
        result[ranked[i]!.index] += 1;
    }

    return result;
}