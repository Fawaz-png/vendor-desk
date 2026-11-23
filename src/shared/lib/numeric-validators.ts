import { z } from "zod";

export const MAX_SAFE_KOBO = Number.MAX_SAFE_INTEGER;
export const MAX_DATABASE_INTEGER = 2_147_483_647;

export const safeIntegerSchema = z
    .number()
    .int()
    .min(Number.MIN_SAFE_INTEGER)
    .max(Number.MAX_SAFE_INTEGER);

export const nonNegativeKoboSchema = z
    .number()
    .int()
    .min(0, "Amount cannot be negative.")
    .max(MAX_SAFE_KOBO, "Amount is above the supported maximum.")
    .refine(Number.isSafeInteger, "Amount is above the supported maximum.");

export const quantitySchema = z
    .number()
    .int()
    .min(0, "Quantity cannot be negative.")
    .max(MAX_DATABASE_INTEGER, "Quantity is above the supported maximum.")
    .refine(Number.isSafeInteger, "Quantity is above the supported maximum.");

export const positiveQuantitySchema = z
    .number()
    .int()
    .min(1, "Quantity must be at least 1.")
    .max(MAX_DATABASE_INTEGER, "Quantity is above the supported maximum.")
    .refine(Number.isSafeInteger, "Quantity is above the supported maximum.");
