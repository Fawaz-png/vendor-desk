import { notFound } from "next/navigation";
import { getStorefrontCheckoutCatalog } from "@/modules/sales/storefront-queries";
import { StorefrontClient } from "@/modules/sales/components/storefront-client";

export const instant = false;

export default async function StorefrontPage({
    params,
}: {
    params: Promise<{ slug: string }>;
}) {
    const { slug } = await params;
    const catalog = await getStorefrontCheckoutCatalog(slug);
    if (!catalog) notFound();

    return <StorefrontClient catalog={catalog} />;
}