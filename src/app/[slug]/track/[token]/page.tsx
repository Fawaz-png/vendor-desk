import { notFound } from "next/navigation";
import { getPublicOrderTracking } from "@/modules/sales/storefront-queries";
import { PublicOrderTracking } from "@/modules/sales/components/public-order-tracking";

export const instant = false;

export default async function PublicOrderTrackingPage({
    params,
}: {
    params: Promise<{ slug: string; token: string }>;
}) {
    const { slug, token } = await params;
    const data = await getPublicOrderTracking(slug, token);
    if (!data) notFound();

    return <PublicOrderTracking data={data} />;
}