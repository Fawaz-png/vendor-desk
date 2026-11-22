import { describe, expect, it } from "vitest";
import {
    restockBatchSchema,
    restockVariantSchema,
} from "./validators";

const variantId = "00000000-0000-4000-8000-000000000001";
const accountId = "00000000-0000-4000-8000-000000000002";
const supplierId = "00000000-0000-4000-8000-000000000003";

function marketRun(overrides: Record<string, unknown> = {}) {
    return {
        stops: [
            {
                items: [
                    {
                        variantId,
                        quantity: 1,
                        costInputMode: "UNIT_COST",
                        amountKobo: 10_000,
                    },
                ],
                fundingMode: "RECORD_PAYMENT",
                payments: [{ accountId, amountKobo: 10_000 }],
            },
        ],
        waybill: {
            amountKobo: 0,
            paymentMode: "ALREADY_OWNED",
        },
        ...overrides,
    };
}

describe("restock market-run schemas", () => {
    it("allows the same variant in different supplier stops", () => {
        const parsed = restockBatchSchema.safeParse(
            marketRun({
                stops: [
                    {
                        items: [
                            {
                                variantId,
                                quantity: 1,
                                costInputMode: "UNIT_COST",
                                amountKobo: 10_000,
                            },
                        ],
                        fundingMode: "RECORD_PAYMENT",
                        payments: [{ accountId, amountKobo: 10_000 }],
                    },
                    {
                        items: [
                            {
                                variantId,
                                quantity: 2,
                                costInputMode: "UNIT_COST",
                                amountKobo: 12_000,
                            },
                        ],
                        fundingMode: "RECORD_PAYMENT",
                        payments: [{ accountId, amountKobo: 24_000 }],
                    },
                ],
                waybill: {
                    amountKobo: 1_000,
                    paymentMode: "PAID_SEPARATELY",
                    accountId,
                },
            }),
        );

        expect(parsed.success).toBe(true);
    });

    it("requires a supplier when stop payments leave an unpaid balance", () => {
        const parsed = restockBatchSchema.safeParse(
            marketRun({
                stops: [
                    {
                        items: [
                            {
                                variantId,
                                quantity: 1,
                                costInputMode: "UNIT_COST",
                                amountKobo: 10_000,
                            },
                        ],
                        fundingMode: "RECORD_PAYMENT",
                        payments: [{ accountId, amountKobo: 9_000 }],
                    },
                ],
            }),
        );

        expect(parsed.success).toBe(false);
    });

    it("rejects overpayment and requires one stop for an included waybill", () => {
        const overpaid = restockBatchSchema.safeParse(
            marketRun({
                stops: [
                    {
                        items: [
                            {
                                variantId,
                                quantity: 1,
                                costInputMode: "UNIT_COST",
                                amountKobo: 10_000,
                            },
                        ],
                        fundingMode: "RECORD_PAYMENT",
                        payments: [{ accountId, amountKobo: 10_001 }],
                        supplierId,
                    },
                ],
            }),
        );
        const ambiguousWaybill = restockBatchSchema.safeParse(
            marketRun({
                stops: [
                    {
                        items: [
                            {
                                variantId,
                                quantity: 1,
                                costInputMode: "UNIT_COST",
                                amountKobo: 10_000,
                            },
                        ],
                        fundingMode: "RECORD_PAYMENT",
                        payments: [{ accountId, amountKobo: 10_000 }],
                    },
                    {
                        items: [
                            {
                                variantId,
                                quantity: 1,
                                costInputMode: "UNIT_COST",
                                amountKobo: 10_000,
                            },
                        ],
                        fundingMode: "RECORD_PAYMENT",
                        payments: [{ accountId, amountKobo: 10_000 }],
                    },
                ],
                waybill: {
                    amountKobo: 500,
                    paymentMode: "INCLUDED_WITH_SUPPLIER",
                },
            }),
        );

        expect(overpaid.success).toBe(false);
        expect(ambiguousWaybill.success).toBe(false);
    });

    it("rejects payments for already-owned stock and future restock dates", () => {
        const paidOwnedStock = restockBatchSchema.safeParse(
            marketRun({
                stops: [
                    {
                        items: [
                            {
                                variantId,
                                quantity: 1,
                                costInputMode: "UNIT_COST",
                                amountKobo: 10_000,
                            },
                        ],
                        fundingMode: "ALREADY_OWNED",
                        payments: [{ accountId, amountKobo: 1 }],
                    },
                ],
            }),
        );
        const futureRestock = restockBatchSchema.safeParse(
            marketRun({ occurredAt: new Date(Date.now() + 60_000) }),
        );

        expect(paidOwnedStock.success).toBe(false);
        expect(futureRestock.success).toBe(false);
    });

    it("continues accepting the legacy flat restockVariant payload", () => {
        const parsed = restockVariantSchema.safeParse({
            variantId,
            quantity: 1,
            costInputMode: "UNIT_COST",
            amountKobo: 10_000,
            fundingMode: "RECORD_PAYMENT",
            amountPaidNowKobo: 10_000,
            accountId,
        });

        expect(parsed.success).toBe(true);
    });
});
