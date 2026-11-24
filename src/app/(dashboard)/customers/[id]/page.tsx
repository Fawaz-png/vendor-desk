import { notFound } from "next/navigation";
import { requireVendorPage } from "@/shared/auth/session";
import { getCustomerDetail } from "@/modules/sales/customer-queries";
import { CustomerDetailWorkspace } from "@/modules/sales/components/customer-detail-workspace";

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function CustomerDetailPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = await params;
    if (!UUID_REGEX.test(id)) notFound();

    const { vendor, role } = await requireVendorPage();
    const detail = await getCustomerDetail({ vendorId: vendor.id, role }, id);
    if (!detail) notFound();

    return (
        <CustomerDetailWorkspace
            vendor={{ businessName: vendor.businessName }}
            role={role}
            detail={detail}
        />
    );
}