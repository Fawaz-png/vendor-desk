"use server";

import { cookies } from "next/headers";

export async function clearActiveVendorCookieAction() {
    const cookieStore = await cookies();
    cookieStore.delete("vd_active_vendor");
}