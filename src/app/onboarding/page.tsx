import { redirect } from "next/navigation";
import { getVendorContext } from "@/shared/auth/session";
import { OnboardingWizard } from "@/modules/workspace/components/onboarding-wizard";
import { getNigerianBanks } from "@/shared/lib/banks";

export const instant = false;

export const metadata = {
    title: "Set Up Your Workspace",
};

export default async function OnboardingPage() {
    const ctx = await getVendorContext();

    // Not signed in -> back to login
    if (!ctx) {
        redirect("/login");
    }

    // Already owns/belongs to a workspace -> straight to dashboard
    if (ctx.vendor) {
        redirect("/dashboard");
    }


    const { banks } = await getNigerianBanks();

    return (
        <OnboardingWizard
            userName={ctx.user.name}
            userEmail={ctx.user.email}
            banks={banks}
        />
    );
}