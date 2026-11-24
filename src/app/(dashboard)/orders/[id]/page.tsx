import { notFound } from "next/navigation";
import { requireVendorPage } from "@/shared/auth/session";
import {
    getOrderDetail,
    getOrderFormOptions,
    getRecentRiders,
} from "@/modules/sales/queries";
import { OrderDetailWorkspace } from "@/modules/sales/components/order-detail-workspace";

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OrderDetailPageProps = {
    params: Promise<{ id: string }>;
};

export default async function OrderDetailPage({
    params,
}: OrderDetailPageProps) {
    const { id } = await params;
    if (!UUID_REGEX.test(id)) notFound();

    const { vendor, role } = await requireVendorPage();

    const [detail, formOptions, recentRiders] = await Promise.all([
        getOrderDetail({ vendorId: vendor.id, role }, id),
        getOrderFormOptions(vendor.id),
        getRecentRiders(vendor.id),
    ]);

    if (!detail) notFound();

    return (
        <OrderDetailWorkspace
            detail={detail}
            role={role}
            enabledFulfillmentModes={vendor.fulfillmentModes}
            formOptions={formOptions}
            recentRiders={recentRiders}
        />
    );
}