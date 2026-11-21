import crypto from "node:crypto";

export type ErrorCode =
    | "VALIDATION_ERROR"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "EXTERNAL_SERVICE_ERROR"
    | "DATABASE_UNAVAILABLE"
    | "INTERNAL_ERROR";

export type ActionResult<T = void> =
    | { ok: true; data: T }
    | {
        ok: false;
        code: ErrorCode;
        error: string;
        fieldErrors?: Record<string, string[]>;
        errorId?: string;
    };

export class AppError extends Error {
    readonly code: ErrorCode;
    readonly fieldErrors?: Record<string, string[]>;

    constructor(
        code: ErrorCode,
        message: string,
        options?: {
            fieldErrors?: Record<string, string[]>;
            cause?: unknown;
        },
    ) {
        super(message, { cause: options?.cause });
        this.name = "AppError";
        this.code = code;
        this.fieldErrors = options?.fieldErrors;
    }
}

/** Next.js redirect() and notFound() work by throwing special internal errors. Never swallow them. */
function isNextNavigationError(err: unknown): boolean {
    if (!err || typeof err !== "object") return false;
    const digest = (err as { digest?: unknown }).digest;
    return (
        typeof digest === "string" &&
        (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND"))
    );
}

export function getPgErrorCode(err: unknown): string | undefined {
    if (!err || typeof err !== "object") return undefined;
    const e = err as { code?: unknown; cause?: { code?: unknown } };
    if (typeof e.code === "string") return e.code;
    if (typeof e.cause?.code === "string") return e.cause.code;
    return undefined;
}

function isNetworkOrDbConnectionError(err: unknown): boolean {
    const code = getPgErrorCode(err);
    if (
        code &&
        ["08000", "08001", "08003", "08006", "ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT"].includes(
            code,
        )
    ) {
        return true;
    }

    const msg =
        err instanceof Error
            ? `${err.message} ${err.cause instanceof Error ? err.cause.message : ""}`
            : "";
    return /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ConnectTimeoutError|connection terminated/i.test(
        msg,
    );
}

export function handleActionError(
    err: unknown,
    context: { action: string; userId?: string; vendorId?: string },
): Extract<ActionResult<never>, { ok: false }> {
    if (isNextNavigationError(err)) {
        throw err;
    }

    if (err instanceof AppError) {
        return {
            ok: false,
            code: err.code,
            error: err.message,
            fieldErrors: err.fieldErrors,
        };
    }

    if (isNetworkOrDbConnectionError(err)) {
        console.error("[DB_UNAVAILABLE]", {
            ...context,
            pgCode: getPgErrorCode(err),
            message: err instanceof Error ? err.message : String(err),
        });
        return {
            ok: false,
            code: "DATABASE_UNAVAILABLE",
            error:
                "Can't reach the server right now. Check your internet connection and try again.",
        };
    }

    const pgCode = getPgErrorCode(err);
    if (pgCode === "23505") {
        return {
            ok: false,
            code: "CONFLICT",
            error: "A record with this value already exists.",
        };
    }
    if (pgCode === "23503") {
        return {
            ok: false,
            code: "NOT_FOUND",
            error: "A related record could not be found. Refresh and try again.",
        };
    }

    // Unexpected bug: generate a short reference ID for user support & log full diagnostics
    const errorId = `ERR-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    console.error(`[${errorId}] Unhandled action error`, {
        ...context,
        pgCode,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
    });

    return {
        ok: false,
        code: "INTERNAL_ERROR",
        error: `Something went wrong on our end (Ref: ${errorId}). Please try again.`,
        errorId,
    };
}