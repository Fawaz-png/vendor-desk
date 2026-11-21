import { describe, expect, it, vi } from "vitest";
import { AppError, getPgErrorCode, handleActionError } from "./errors";

describe("error handling utilities", () => {
    it("passes AppError messages and fieldErrors cleanly to the user", () => {
        const err = new AppError("CONFLICT", "That link is already taken.", {
            fieldErrors: { slug: ["Already taken"] },
        });

        const result = handleActionError(err, { action: "createWorkspace" });
        expect(result).toEqual({
            ok: false,
            code: "CONFLICT",
            error: "That link is already taken.",
            fieldErrors: { slug: ["Already taken"] },
        });
    });

    it("re-throws Next.js redirect errors so navigation never breaks", () => {
        const redirectErr = Object.assign(new Error("NEXT_REDIRECT"), {
            digest: "NEXT_REDIRECT;replace;/dashboard;307;",
        });

        expect(() =>
            handleActionError(redirectErr, { action: "createWorkspace" }),
        ).toThrow("NEXT_REDIRECT");
    });

    it("translates Drizzle-wrapped Postgres 23505 unique violations", () => {
        const drizzleErr = {
            message: "Failed query",
            cause: { code: "23505" },
        };

        expect(getPgErrorCode(drizzleErr)).toBe("23505");
        const result = handleActionError(drizzleErr, { action: "createWorkspace" });
        expect(result.code).toBe("CONFLICT");
    });

    it("translates network/offline failures into DATABASE_UNAVAILABLE", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => { });
        const offlineErr = new TypeError("fetch failed");

        const result = handleActionError(offlineErr, { action: "createWorkspace" });
        expect(result.code).toBe("DATABASE_UNAVAILABLE");
        expect(result.error).toContain("internet connection");
        spy.mockRestore();
    });

    it("attaches a traceable ERR- reference ID for unexpected crashes", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => { });
        const result = handleActionError(new Error("syntax error near null"), {
            action: "getWorkspaceOverview",
        });

        expect(result.code).toBe("INTERNAL_ERROR");
        expect(result.errorId).toMatch(/^ERR-[A-F0-9]{6}$/);
        expect(result.error).toContain(result.errorId);
        spy.mockRestore();
    });
});