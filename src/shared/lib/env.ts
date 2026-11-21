import { z } from "zod";

const serverEnvSchema = z.object({
    DATABASE_URL: z
        .string()
        .trim()
        .refine(
            (val) =>
                val.startsWith("postgres://") || val.startsWith("postgresql://"),
            "DATABASE_URL must be a valid PostgreSQL URL",
        ),
    BETTER_AUTH_SECRET: z
        .string()
        .min(16, "BETTER_AUTH_SECRET must be at least 16 characters"),
    BETTER_AUTH_URL: z.url({
        error: "BETTER_AUTH_URL must be a valid http(s) URL",
    }),
    NEXT_PUBLIC_APP_URL: z
        .url({
            error: "NEXT_PUBLIC_APP_URL must be a valid http(s) URL",
        })
        .default("http://localhost:3000"),
    PAYSTACK_SECRET_KEY: z.string().min(1).optional(),
    NODE_ENV: z
        .enum(["development", "test", "production"])
        .default("development"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
    if (cachedEnv) return cachedEnv;

    const parsed = serverEnvSchema.safeParse(process.env);
    if (!parsed.success) {
        const formatted = parsed.error.issues
            .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
            .join("\n");
        throw new Error(`Invalid environment configuration:\n${formatted}`);
    }

    cachedEnv = parsed.data;
    return cachedEnv;
}