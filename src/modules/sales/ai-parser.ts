import { randomBytes } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
    FULFILLMENT_MODES,
    PAYMENT_METHODS,
    normalizeCustomerPhone,
    normalizeInstagramHandle,
    type FulfillmentMode,
    type PaymentMethod,
} from "./constants";
import { SalesServiceError } from "./service";

export interface ParserCatalogVariant {
    variantId: string;
    productName: string;
    variantLabel: string;
    sellingPriceKobo: number;
}

export interface ParserDeliveryZone {
    name: string;
    feeKobo: number | null;
}

export interface ParsedWhatsAppItem {
    variantId: string | null;
    customName: string | null;
    quantity: number;
    unitPriceKobo?: number;
}

export interface ParsedWhatsAppOrderDraft {
    customer: {
        name: string;
        phone: string | null;
        instagramHandle: string | null;
        deliveryAddress: string | null;
    };
    items: ParsedWhatsAppItem[];
    fulfillmentMode: FulfillmentMode;
    deliveryZoneName: string | null;
    deliveryFeeKobo: number;
    paymentMode: "PAID" | "PART_PAID" | "UNPAID";
    amountPaidKobo: number;
    paymentMethod: PaymentMethod;
    paymentDueDate: string | null; // YYYY-MM-DD
    notes: string | null;
    warnings: string[];
}

const aiRawResponseSchema = z.object({
    customer: z
        .object({
            name: z.string().trim().nullish().catch(null),
            phone: z.string().trim().nullish().catch(null),
            instagramHandle: z.string().trim().nullish().catch(null),
            deliveryAddress: z.string().trim().nullish().catch(null),
        })
        .catch({}),
    items: z
        .array(
            z.object({
                variantId: z.string().trim().nullish().catch(null),
                customName: z.string().trim().nullish().catch(null),
                quantity: z.coerce.number().int().min(1).max(10_000).catch(1),
                unitPriceNaira: z.coerce.number().min(0).nullish().catch(null),
            }),
        )
        .catch([]),
    fulfillmentMode: z.enum(FULFILLMENT_MODES).catch("DYNAMIC_QUOTE"),
    deliveryZoneName: z.string().trim().nullish().catch(null),
    deliveryFeeNaira: z.coerce.number().min(0).catch(0),
    paymentMode: z.enum(["PAID", "PART_PAID", "UNPAID"]).catch("UNPAID"),
    amountPaidNaira: z.coerce.number().min(0).catch(0),
    paymentMethod: z.enum(PAYMENT_METHODS).catch("BANK_TRANSFER"),
    paymentDueDate: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullish()
        .catch(null),
    notes: z.string().trim().nullish().catch(null),
    warnings: z
        .array(z.string().trim())
        .catch([])
        .transform((arr) => arr.filter((s) => s.length > 0)),
});

/**
 * Strips WhatsApp export timestamps, encryption banners, and formatting noise
 * while keeping speaker names and message order intact.
 */
export function cleanWhatsAppTranscript(rawText: string): string {
    return rawText
        .replace(/\r\n/g, "\n")
        .replace(/^\uFEFF/, "")
        .split("\n")
        .map((line) =>
            line
                // [10:14 AM], [14:02, 24/11/2026], [10:42 AM, 11/24/2026]
                .replace(
                    /^\[?(?:\d{1,2}[:/.-]\d{1,2}(?:[:/.-]\d{2,4})?(?:,\s*|\s+))?\d{1,2}:\d{2}(?::\d{2})?(?:\s?[APMapm]{2})?(?:,\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})?\]?\s*[-–]?\s*/,
                    "",
                )
                // Leading WhatsApp tilde before unsaved contact name
                .replace(/^~\s*/, "")
                .trim(),
        )
        .filter((line) => {
            if (!line) return false;
            const lower = line.toLowerCase();
            if (lower.includes("messages and calls are end-to-end encrypted")) {
                return false;
            }
            if (lower === "<media omitted>" || lower === "image omitted") {
                return false;
            }
            return true;
        })
        .join("\n")
        .trim();
}

export function getLagosDateContext(now = new Date()): {
    isoDate: string;
    weekday: string;
} {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "long",
    }).formatToParts(now);

    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return {
        isoDate: `${map.year}-${map.month}-${map.day}`,
        weekday: map.weekday ?? "Monday",
    };
}

function nairaToKoboSafe(naira: number | null | undefined): number {
    if (!naira || !Number.isFinite(naira) || naira <= 0) return 0;
    return Math.round(naira * 100);
}

function createParserFailure(
    message: string,
    error: unknown,
    models: readonly string[],
): SalesServiceError {
    const errorId = `AI-${randomBytes(3).toString("hex").toUpperCase()}`;
    console.error(`[${errorId}] Gemini order parser failed`, {
        models,
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
    });
    return new SalesServiceError("VALIDATION", `${message} (Ref: ${errorId})`);
}

function normalizeCatalogName(name: string): string {
    return name
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function findCatalogVariantByName(
    name: string | null | undefined,
    catalog: readonly ParserCatalogVariant[],
): ParserCatalogVariant | null {
    const normalizedName = name ? normalizeCatalogName(name) : "";
    if (!normalizedName) return null;

    const matches = catalog.filter((variant) => {
        const productName = normalizeCatalogName(variant.productName);
        const variantLabel = normalizeCatalogName(variant.variantLabel);
        return (
            normalizedName === productName ||
            (variantLabel !== "default" &&
                normalizedName === `${productName} ${variantLabel}`)
        );
    });

    return matches.length === 1 ? matches[0] : null;
}

/**
 * Validates raw LLM JSON, converts whole Naira to kobo deterministically,
 * and rejects any hallucinated variantId.
 */
export function mapParsedResponseToDraft(
    rawJson: unknown,
    catalog: readonly ParserCatalogVariant[],
): ParsedWhatsAppOrderDraft {
    const parsed = aiRawResponseSchema.parse(rawJson);
    const validVariantIds = new Set(catalog.map((v) => v.variantId));
    const warnings = parsed.warnings.filter((warning) => {
        if (!/catalog|not found|not matched|could not match/i.test(warning)) {
            return true;
        }
        const quotedName = warning.match(/["'‘“](.+?)["'’”]/)?.[1];
        if (quotedName) {
            return !findCatalogVariantByName(quotedName, catalog);
        }
        return !parsed.items.length || parsed.items.some((item) => {
            return (
                !findCatalogVariantByName(item.customName, catalog) &&
                !(item.variantId && validVariantIds.has(item.variantId))
            );
        });
    });

    const items: ParsedWhatsAppItem[] = [];
    for (const item of parsed.items) {
        if (item.variantId && validVariantIds.has(item.variantId)) {
            items.push({
                variantId: item.variantId,
                customName: null,
                quantity: item.quantity,
                ...(item.unitPriceNaira != null
                    ? { unitPriceKobo: nairaToKoboSafe(item.unitPriceNaira) }
                    : {}),
            });
        } else {
            const fallbackName = item.customName?.trim() || "Unmatched item";
            const matchedVariant = findCatalogVariantByName(fallbackName, catalog);
            if (matchedVariant) {
                items.push({
                    variantId: matchedVariant.variantId,
                    customName: null,
                    quantity: item.quantity,
                    ...(item.unitPriceNaira != null
                        ? { unitPriceKobo: nairaToKoboSafe(item.unitPriceNaira) }
                        : {}),
                });
                continue;
            }
            if (item.variantId) {
                warnings.push(
                    `Could not match "${fallbackName}" to your catalog — review item.`,
                );
            }
            items.push({
                variantId: null,
                customName: fallbackName,
                quantity: item.quantity,
                unitPriceKobo: nairaToKoboSafe(item.unitPriceNaira),
            });
        }
    }

    if (items.length === 0) {
        warnings.push("No items were clearly detected — add the items manually.");
    }

    const customerName = parsed.customer.name?.trim() ?? "";
    if (!customerName) {
        warnings.push("Customer name wasn't in the chat — enter a name.");
    }

    return {
        customer: {
            name: customerName,
            phone: normalizeCustomerPhone(parsed.customer.phone),
            instagramHandle: normalizeInstagramHandle(parsed.customer.instagramHandle),
            deliveryAddress: parsed.customer.deliveryAddress?.trim() || null,
        },
        items,
        fulfillmentMode: parsed.fulfillmentMode,
        deliveryZoneName: parsed.deliveryZoneName?.trim() || null,
        deliveryFeeKobo: nairaToKoboSafe(parsed.deliveryFeeNaira),
        paymentMode: parsed.paymentMode,
        amountPaidKobo: nairaToKoboSafe(parsed.amountPaidNaira),
        paymentMethod: parsed.paymentMethod,
        paymentDueDate: parsed.paymentDueDate ?? null,
        notes: parsed.notes?.trim() || null,
        warnings: [...new Set(warnings)],
    };
}

function buildSystemInstruction(
    lagosDate: { isoDate: string; weekday: string },
    catalog: readonly ParserCatalogVariant[],
    zones: readonly ParserDeliveryZone[],
): string {
    const catalogJson = JSON.stringify(
        catalog.map((v) => ({
            id: v.variantId,
            name: v.productName,
            variant: v.variantLabel,
            priceNaira: Math.round(v.sellingPriceKobo / 100),
        })),
    );

    const zonesJson = JSON.stringify(
        zones.map((z) => ({
            name: z.name,
            feeNaira: z.feeKobo !== null ? Math.round(z.feeKobo / 100) : null,
        })),
    );

    return `You extract structured sales orders from Nigerian WhatsApp, Instagram, and Facebook DM chats into JSON.
Today's date in Lagos (WAT) is ${lagosDate.weekday}, ${lagosDate.isoDate}.

RULES:
1. Chats may be clean English, hurried SMS shorthand ("tsf", "bal", "ph1", "2pcs", "clr"), informal/broken English, or Nigerian Pidgin ("abeg", "I don drop 5k", "I go pay rider", "run 2 for me").
2. Multi-message threads: later corrections OVERRIDE earlier quantities, shades, or addresses (e.g. "actually make it 3" -> quantity 3).
3. Convert Nigerian money shorthand to WHOLE NAIRA numbers (never kobo): "10k" -> 10000, "2.5k" -> 2500, "15,500" -> 15500.
4. Match items to VENDOR_CATALOG using the exact "id" as variantId ONLY when confident. If ambiguous (e.g. buyer said "gloss" when multiple shades exist) or not in catalog, set variantId to null, put a short customName, and add a clear warning in "warnings".
5. Only set unitPriceNaira on a catalog item if the chat explicitly states a negotiated/custom price; otherwise omit it so the app uses the catalog price.
6. Fulfillment modes:
   - "PAY_RIDER_DIRECTLY": buyer says they will pay the rider / dispatch directly ("rider collect", "I go pay rider"). Leave deliveryFeeNaira as 0.
   - "FIXED_ZONE": matches one of VENDOR_ZONES with a known fee.
   - "DYNAMIC_QUOTE": delivery needed but fee not fixed yet, or custom quoted delivery fee paid to vendor.
   - "PICKUP": buyer says pickup / coming to collect / park pickup.
   - "DIGITAL_OR_SERVICE": service or digital product with no physical delivery.
7. Payment:
   - "PAID": buyer paid in full ("I don send all", "paid 15k" matching total).
   - "PART_PAID": deposit paid with balance later ("sent 5k, balance Friday"). Resolve relative dates ("Friday", "tomorrow", "next week") against ${lagosDate.isoDate} as YYYY-MM-DD.
   - "UNPAID": no payment made yet or payment not mentioned.
8. Never invent phone numbers, addresses, or payments that aren't in the text.

VENDOR_CATALOG: ${catalogJson}
VENDOR_ZONES: ${zonesJson}

OUTPUT STRICT JSON MATCHING THIS SHAPE:
{
  "customer": { "name": string|null, "phone": string|null, "instagramHandle": string|null, "deliveryAddress": string|null },
  "items": [{ "variantId": string|null, "customName": string|null, "quantity": number, "unitPriceNaira": number|null }],
  "fulfillmentMode": "FIXED_ZONE"|"PAY_RIDER_DIRECTLY"|"DYNAMIC_QUOTE"|"PICKUP"|"DIGITAL_OR_SERVICE",
  "deliveryZoneName": string|null,
  "deliveryFeeNaira": number,
  "paymentMode": "PAID"|"PART_PAID"|"UNPAID",
  "amountPaidNaira": number,
  "paymentMethod": "BANK_TRANSFER"|"CASH"|"POS"|"PAYSTACK"|"OTHER",
  "paymentDueDate": "YYYY-MM-DD"|null,
  "notes": string|null,
  "warnings": string[]
}

EXAMPLES:
- "2x berry nd 1 clr, lekki ph1, Tola 08031234567, tsf 10k bal fri" -> paymentMode: "PART_PAID", amountPaidNaira: 10000, paymentMethod: "BANK_TRANSFER", paymentDueDate resolved to next Friday.
- "Abeg package 3 big size for me, I go pay rider when he reach Yaba" -> fulfillmentMode: "PAY_RIDER_DIRECTLY", deliveryFeeNaira: 0, deliveryAddress: "Yaba".`;
}

export async function parseWhatsAppOrder(input: {
    rawText: string;
    catalog: readonly ParserCatalogVariant[];
    deliveryZones: readonly ParserDeliveryZone[];
}): Promise<ParsedWhatsAppOrderDraft> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
        throw new SalesServiceError(
            "VALIDATION",
            "AI paste is not configured yet. Add GEMINI_API_KEY to .env.local or enter the order manually.",
        );
    }

    const cleanedText = cleanWhatsAppTranscript(input.rawText);
    if (cleanedText.length < 3) {
        throw new SalesServiceError(
            "VALIDATION",
            "Paste a customer message or chat snippet first.",
        );
    }

    const ai = new GoogleGenAI({ apiKey });
    const lagosDate = getLagosDateContext();
    const primaryModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
    const envFallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? "")
        .split(",")
        .map((model) => model.trim())
        .filter(Boolean);
    const modelsToTry = [
        ...new Set([
            primaryModel,
            ...envFallbacks,
            "gemini-3.5-flash-lite",
            "gemini-3.6-flash",
        ]),
    ];
    const systemInstruction = buildSystemInstruction(
        lagosDate,
        input.catalog,
        input.deliveryZones,
    );

    let lastError: unknown = null;

    for (const model of modelsToTry) {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                const response = await ai.models.generateContent({
                    model,
                    contents: `CHAT TO PARSE:\n${cleanedText}`,
                    config: {
                        systemInstruction,
                        responseMimeType: "application/json",
                        temperature: 0.1,
                    },
                });

                const rawTextResponse = response.text?.trim();
                if (!rawTextResponse) {
                    throw new Error("Empty response from Gemini");
                }

                const cleanedJsonText = rawTextResponse
                    .replace(/^```(?:json)?\s*/i, "")
                    .replace(/\s*```$/, "")
                    .trim();
                const parsedJson: unknown = JSON.parse(cleanedJsonText);
                return mapParsedResponseToDraft(parsedJson, input.catalog);
            } catch (error) {
                if (error instanceof SalesServiceError) throw error;
                lastError = error;

                const msg = error instanceof Error ? error.message : String(error);
                const isAuthError =
                    /api key|permission|unauthenticated|401|403/i.test(msg);
                if (isAuthError) {
                    throw createParserFailure(
                        "The AI parser couldn't authenticate. Please contact support if this continues.",
                        error,
                        [model],
                    );
                }

                const isUnavailable =
                    /503|unavailable|high demand|overloaded/i.test(msg);
                const isNotFound = /404|not_found|no longer available/i.test(msg);
                const isRateLimit = /429|quota|rate/i.test(msg);

                console.warn("[sales/ai-parser] Model attempt failed", {
                    model,
                    attempt: attempt + 1,
                    message: msg,
                });

                if (isNotFound) break;
                if (isUnavailable && attempt === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 900));
                    continue;
                }
                if (isUnavailable || isRateLimit) break;
                break;
            }
        }
    }

    const finalMsg =
        lastError instanceof Error ? lastError.message : String(lastError ?? "");

    if (/503|unavailable|high demand|overloaded/i.test(finalMsg)) {
        throw createParserFailure(
            "AI service is temporarily busy right now. Tap Auto-fill again in a few seconds, or enter the order manually.",
            lastError,
            modelsToTry,
        );
    }
    if (/429|quota|rate/i.test(finalMsg)) {
        throw createParserFailure(
            "AI parser hit its temporary rate limit. Wait a few seconds and try again.",
            lastError,
            modelsToTry,
        );
    }
    if (/404|not_found|no longer available/i.test(finalMsg)) {
        throw createParserFailure(
            "The configured AI models aren't available to this account. Please contact support.",
            lastError,
            modelsToTry,
        );
    }

    throw createParserFailure(
        "Could not read that chat automatically right now. Try pasting a shorter snippet or enter the order manually.",
        lastError,
        modelsToTry,
    );
}