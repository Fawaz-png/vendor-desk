import { notFound } from "next/navigation";
import { getPublicStorefront } from "@/modules/workspace/queries";
import { formatNairaCompact, formatPriceRange } from "@/shared/lib/formatters";

export const instant = false;

export default async function StorefrontPage({
    params,
}: {
    params: Promise<{ slug: string }>;
}) {
    const { slug } = await params;
    const storefront = await getPublicStorefront(slug);
    if (!storefront) notFound();

    const whatsappDigits = storefront.whatsappNumber?.replace(/\D/g, "") ?? "";
    const whatsappNumber = whatsappDigits.startsWith("0")
        ? `234${whatsappDigits.slice(1)}`
        : whatsappDigits;
    const whatsappUrl = whatsappNumber
        ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
            `Hello ${storefront.businessName}, I would like to ask about your products.`,
        )}`
        : null;

    return (
        <main className="min-h-screen bg-background">
            <header className="border-b border-border bg-card">
                <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-8 sm:px-8 sm:py-12">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                        Storefront
                    </p>
                    <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                        <div>
                            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                {storefront.businessName}
                            </h1>
                            {storefront.tagline && (
                                <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                                    {storefront.tagline}
                                </p>
                            )}
                        </div>
                        {whatsappUrl && (
                            <a
                                href={whatsappUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-foreground px-5 text-sm font-medium text-background hover:opacity-90"
                            >
                                Ask on WhatsApp
                            </a>
                        )}
                    </div>
                </div>
            </header>

            <section className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
                <div className="mb-5 flex items-end justify-between gap-4">
                    <div>
                        <h2 className="text-xl font-semibold text-foreground">
                            Items
                        </h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Prices are shown in Nigerian naira.
                        </p>
                    </div>
                    <span className="text-xs text-muted-foreground">
                        {storefront.products.length}{" "}
                        {storefront.products.length === 1 ? "item" : "items"}
                    </span>
                </div>

                {storefront.products.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
                        <h3 className="text-base font-semibold text-foreground">
                            This shop is getting ready
                        </h3>
                        <p className="mt-2 text-sm text-muted-foreground">
                            Items will appear here when they are ready to buy.
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {storefront.products.map((product) => (
                            <article
                                key={product.id}
                                className="overflow-hidden rounded-2xl border border-border bg-card"
                            >
                                <div className="aspect-[4/3] bg-secondary/60">
                                    {product.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={product.imageUrl}
                                            alt={product.name}
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-full items-center justify-center text-3xl font-semibold text-muted-foreground/50">
                                            {product.name.slice(0, 2).toUpperCase()}
                                        </div>
                                    )}
                                </div>
                                <div className="p-4">
                                    <h3 className="text-base font-semibold text-foreground">
                                        {product.name}
                                    </h3>
                                    {product.description && (
                                        <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">
                                            {product.description}
                                        </p>
                                    )}
                                    <p className="money mt-3 text-lg font-bold text-foreground">
                                        {formatPriceRange(
                                            product.minSellingPriceKobo,
                                            product.maxSellingPriceKobo,
                                        )}
                                    </p>
                                    {!product.isSimpleProduct && (
                                        <ul className="mt-3 space-y-1.5 border-t border-border pt-3">
                                            {product.variants.map((variant) => (
                                                <li
                                                    key={`${product.id}-${variant.label}`}
                                                    className="flex items-center justify-between gap-3 text-sm"
                                                >
                                                    <span className="text-muted-foreground">
                                                        {variant.label}
                                                        {variant.isSoldOut && " · Sold out"}
                                                    </span>
                                                    <span className="money font-medium text-foreground">
                                                        {formatNairaCompact(
                                                            variant.sellingPriceKobo,
                                                        )}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </section>

            <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted-foreground">
                {storefront.instagramHandle
                    ? `Follow @${storefront.instagramHandle} for updates.`
                    : `Contact ${storefront.businessName} to place an order.`}
            </footer>
        </main>
    );
}
