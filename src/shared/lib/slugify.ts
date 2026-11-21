export const RESERVED_SLUGS = new Set([
    "api",
    "auth",
    "login",
    "signup",
    "register",
    "logout",
    "onboarding",
    "dashboard",
    "orders",
    "catalog",
    "products",
    "finance",
    "ledger",
    "bills",
    "budgets",
    "customers",
    "suppliers",
    "settings",
    "admin",
    "app",
    "public",
    "static",
    "_next",
    "favicon.ico",
]);

export function slugify(input: string): string {
    return input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

export function isReservedSlug(slug: string): boolean {
    return RESERVED_SLUGS.has(slug.toLowerCase());
}