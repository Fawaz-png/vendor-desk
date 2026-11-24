import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generateContentMock } = vi.hoisted(() => ({
    generateContentMock: vi.fn(),
}));

vi.mock("@google/genai", () => ({
    GoogleGenAI: class {
        models = { generateContent: generateContentMock };
    },
}));

import {
    cleanWhatsAppTranscript,
    mapParsedResponseToDraft,
    parseWhatsAppOrder,
} from "./ai-parser";

describe("WhatsApp AI parser input handling", () => {
    it("strips common WhatsApp timestamp formats", () => {
        expect(
            cleanWhatsAppTranscript(
                "[10:14 AM] Ada: Hello\n[14:02, 24/11/2026] Tunde: Order",
            ),
        ).toBe("Ada: Hello\nTunde: Order");
    });

    it("uses safe fallbacks for malformed model response fields", () => {
        const draft = mapParsedResponseToDraft(
            {
                customer: null,
                items: [
                    {
                        variantId: 42,
                        customName: null,
                        quantity: "invalid",
                        unitPriceNaira: "invalid",
                    },
                ],
                fulfillmentMode: null,
                deliveryZoneName: 42,
                deliveryFeeNaira: "invalid",
                paymentMode: null,
                amountPaidNaira: "invalid",
                paymentMethod: null,
                paymentDueDate: null,
                notes: 42,
                warnings: [" ", 42],
            },
            [],
        );

        expect(draft).toMatchObject({
            customer: {
                name: "",
                phone: null,
                instagramHandle: null,
                deliveryAddress: null,
            },
            items: [
                {
                    variantId: null,
                    customName: "Unmatched item",
                    quantity: 1,
                    unitPriceKobo: 0,
                },
            ],
            fulfillmentMode: "DYNAMIC_QUOTE",
            deliveryZoneName: null,
            deliveryFeeKobo: 0,
            paymentMode: "UNPAID",
            amountPaidKobo: 0,
            paymentMethod: "BANK_TRANSFER",
            paymentDueDate: null,
            notes: null,
        });
        expect(draft.warnings).toContain(
            "Customer name wasn't in the chat — enter a name.",
        );
        expect(draft.warnings).not.toContain(" ");
    });

    it("matches exact catalog names and removes false model catalog warnings", () => {
        const catalog = [
            {
                variantId: "variant-clear",
                productName: "Clear Peptide Gloss",
                variantLabel: "Default",
                sellingPriceKobo: 400_000,
            },
            {
                variantId: "variant-glow",
                productName: "Glow Drip Lip Oil",
                variantLabel: "Default",
                sellingPriceKobo: 450_000,
            },
        ];

        const draft = mapParsedResponseToDraft(
            {
                customer: { name: "Zainab" },
                items: [
                    { customName: "Clear Peptide Gloss", quantity: 2 },
                    { customName: "Glow Drip Lip Oil", quantity: 1 },
                ],
                fulfillmentMode: "DYNAMIC_QUOTE",
                paymentMode: "PAID",
                paymentMethod: "BANK_TRANSFER",
                warnings: [
                    "Item 'Clear Peptide Gloss' not found in catalog, using customName.",
                    "Item 'Glow Drip Lip Oil' not matched to catalog.",
                ],
            },
            catalog,
        );

        expect(draft.items).toEqual([
            {
                variantId: "variant-clear",
                customName: null,
                quantity: 2,
            },
            {
                variantId: "variant-glow",
                customName: null,
                quantity: 1,
            },
        ]);
        expect(draft.warnings).toEqual([]);
    });

    describe("backend generation flow", () => {
        beforeEach(() => {
            vi.stubEnv("GEMINI_API_KEY", "test-api-key");
            vi.stubEnv("GEMINI_MODEL", "primary-test-model");
            vi.stubEnv("GEMINI_FALLBACK_MODELS", "secondary-test-model");
            generateContentMock.mockReset();
        });

        afterEach(() => {
            vi.useRealTimers();
            vi.unstubAllEnvs();
        });

        it.each([
            {
                chat: "Need 3 black cargo pants size 32. Change that to 4. Deliver to Sample Street, Lagos. Name Ada Example. Paid 25000.",
                customer: { name: "Ada Example", phone: "08000000000" },
                item: { customName: "black cargo pants size 32", quantity: 4 },
                paymentMode: "PART_PAID",
                amountPaidNaira: 25000,
            },
            {
                chat: "[10:14 AM] Customer: I need 3 peach lip oils and 1 clear gloss.\n[10:15 AM] Customer: Deliver to Sample Road, Lagos.\n[10:18 AM] Customer: I transferred 15000 and will pay the balance on delivery.",
                customer: { name: "Customer Example", phone: "08000000000" },
                item: { customName: "peach lip oil", quantity: 3 },
                paymentMode: "PART_PAID",
                amountPaidNaira: 15000,
            },
            {
                chat: "[14:02, 24/11/2026] Customer: 2 peptide gloss and 1 glow lip oil\n[14:08, 24/11/2026] Customer: Send to Sample District, Lagos\n[14:14, 24/11/2026] Customer: Sent 15000",
                customer: { name: "Customer Example", phone: "08000000000" },
                item: { customName: "peptide gloss", quantity: 2 },
                paymentMode: "PART_PAID",
                amountPaidNaira: 15000,
            },
        ])("sends a cleaned order chat to the configured model and maps its result", async ({
            chat,
            customer,
            item,
            paymentMode,
            amountPaidNaira,
        }) => {
            generateContentMock.mockResolvedValueOnce({
                text: JSON.stringify({
                    customer: {
                        ...customer,
                        deliveryAddress: "Sample Road, Lagos",
                    },
                    items: [item],
                    fulfillmentMode: "DYNAMIC_QUOTE",
                    deliveryFeeNaira: 0,
                    paymentMode,
                    amountPaidNaira,
                    paymentMethod: "BANK_TRANSFER",
                    warnings: [],
                }),
            });

            const draft = await parseWhatsAppOrder({
                rawText: chat,
                catalog: [],
                deliveryZones: [],
            });

            expect(draft.customer.name).toBe(customer.name);
            expect(draft.items[0]).toMatchObject(item);
            expect(draft.paymentMode).toBe(paymentMode);
            expect(draft.amountPaidKobo).toBe(amountPaidNaira * 100);
            expect(generateContentMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    model: "primary-test-model",
                    contents: expect.stringContaining(
                        cleanWhatsAppTranscript(chat),
                    ),
                    config: expect.objectContaining({
                        responseMimeType: "application/json",
                    }),
                }),
            );
        });

        it("retries a transient overload, then succeeds on the same model", async () => {
            vi.useFakeTimers();
            generateContentMock
                .mockRejectedValueOnce(new Error("503 service unavailable"))
                .mockResolvedValueOnce({
                    text: JSON.stringify({
                        customer: { name: "Test Customer" },
                        items: [{ customName: "test item", quantity: 1 }],
                        fulfillmentMode: "PICKUP",
                        paymentMode: "UNPAID",
                        paymentMethod: "CASH",
                        warnings: [],
                    }),
                });

            const result = parseWhatsAppOrder({
                rawText: "Need one test item",
                catalog: [],
                deliveryZones: [],
            });
            await vi.advanceTimersByTimeAsync(900);

            await expect(result).resolves.toMatchObject({
                customer: { name: "Test Customer" },
                items: [{ customName: "test item", quantity: 1 }],
            });
            expect(generateContentMock).toHaveBeenCalledTimes(2);
            expect(generateContentMock.mock.calls[0][0].model).toBe(
                "primary-test-model",
            );
            expect(generateContentMock.mock.calls[1][0].model).toBe(
                "primary-test-model",
            );
        });

        it("uses the next model after the primary model returns not found", async () => {
            generateContentMock
                .mockRejectedValueOnce(new Error("404 model not found"))
                .mockResolvedValueOnce({
                    text: JSON.stringify({
                        customer: { name: "Test Customer" },
                        items: [{ customName: "test item", quantity: 1 }],
                        fulfillmentMode: "PICKUP",
                        paymentMode: "UNPAID",
                        paymentMethod: "CASH",
                        warnings: [],
                    }),
                });

            await expect(
                parseWhatsAppOrder({
                    rawText: "Need one test item",
                    catalog: [],
                    deliveryZones: [],
                }),
            ).resolves.toMatchObject({
                customer: { name: "Test Customer" },
            });
            expect(generateContentMock.mock.calls[0][0].model).toBe(
                "primary-test-model",
            );
            expect(generateContentMock.mock.calls[1][0].model).toBe(
                "secondary-test-model",
            );
        });
    });
});
