import { redirect } from "next/navigation";
import { getVendorContext } from "@/shared/auth/session";

export const instant = false;

export default async function HomePage() {
  const ctx = await getVendorContext();

  if (!ctx) {
    redirect("/login");
  }

  if (!ctx.vendor) {
    redirect("/onboarding");
  }

  redirect("/dashboard");
}