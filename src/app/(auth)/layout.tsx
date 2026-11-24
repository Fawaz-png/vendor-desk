import { redirect } from "next/navigation";
import { Layers } from "lucide-react";
import { getVendorContext } from "@/shared/auth/session";
import { AuthShowcase } from "@/shared/components/auth-showcase";

export const instant = false;

export default async function AuthLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const ctx = await getVendorContext();

    if (ctx) {
        if (ctx.vendor) {
            redirect("/dashboard");
        }
        redirect("/onboarding");
    }

    return (
        <div className="grid min-h-dvh w-full grid-cols-1 lg:grid-cols-2">
            <AuthShowcase />

            <div className="flex min-w-0 flex-col justify-center bg-background px-4 py-6 sm:px-8 sm:py-10 lg:px-10 xl:px-14">
                <div className="mx-auto w-full max-w-[400px]">
                    {/* Mobile Brand Header */}
                    <div className="mb-6 flex items-center gap-2.5 sm:mb-8 lg:hidden">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-foreground text-background">
                            <Layers className="h-4 w-4 stroke-[2.2]" />
                        </div>
                        <span className="text-base font-semibold tracking-tight text-foreground">
                            VendorDesk
                        </span>
                    </div>

                    <div className="editorial-card rounded-2xl border border-border bg-card p-4 sm:p-8">
                        {children}
                    </div>
                </div>
            </div>
        </div>
    );
}