import { requireVendorPage } from "@/shared/auth/session";
import { DashboardShell } from "@/shared/components/dashboard-shell";

export const instant = false;

export default async function DashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const { user, vendor, role } = await requireVendorPage();

    return (
        <DashboardShell
            vendor={{
                id: vendor.id,
                businessName: vendor.businessName,
                slug: vendor.slug,
            }}
            user={{
                name: user.name,
                email: user.email,
            }}
            role={role}
        >
            {children}
        </DashboardShell>
    );
}