import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");

    return {
        test: {
            environment: "node",
            include: ["src/**/*.test.ts"],
            env,
            testTimeout: 60_000,
            hookTimeout: 60_000,
        },
        resolve: {
            alias: {
                "@": path.resolve(import.meta.dirname, "./src"),
            },
        },
    };
});