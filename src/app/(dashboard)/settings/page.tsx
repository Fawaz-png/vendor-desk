import Link from "next/link";
import {
    ArrowRight,
    Building2,
    ExternalLink,
    Landmark,
    Shield,
    Store,
    Truck,
    Users,
} from "lucide-react";
import { requireVendorPage } from "@/shared/auth/session";
import { getWorkspaceOverview } from "@/modules/workspace/queries";
import { StorefrontCopyButton } from "@/modules/workspace/components/storefront-copy-button";

export const instant = false;

export const metadata = {
    title: "Settings",
};

export default async function SettingsPage() {
    const { vendor, role } = await requireVendorPage();
    const overview = await getWorkspaceOverview(vendor.id);

    const baseUrl =
        process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ??
        "http://localhost:3000";
    const storefrontUrl = `${baseUrl}/${vendor.slug}`;
    const displayUrl = storefrontUrl.replace(/^https?:\/\//, "");

    const sections = [
        {
            title: "Business details",
            description: "Name, category, WhatsApp, Instagram, and receipt info.",
            meta: vendor.businessCategory || "Profile",
            href: "/settings/profile",
            icon: Building2,
            iconBg: "bg-accent text-accent-foreground",
        },
        {
            title: "Receiving accounts",
            description: "Bank accounts and Cash on Hand shown on your invoices.",
            meta: `${overview.accounts.length} active`,
            href: "/accounts",
            icon: Landmark,
            iconBg: "bg-emerald-50 text-emerald-700",
        },
        {
            title: "Sales channels",
            description: "Where customer orders come from across chat and web.",
            meta: `${overview.salesChannelsCount} active`,
            href: "/settings/channels",
            icon: Store,
            iconBg: "bg-amber-50 text-amber-700",
        },
        {
            title: "Delivery areas",
            description: "Set delivery locations and dispatch fees for checkout.",
            meta: "Zones & fees",
            href: "/settings/delivery",
            icon: Truck,
            iconBg: "bg-sky-50 text-sky-700",
        },
        {
            title: "Team access",
            description: "Invite staff or an accountant with role-based permissions.",
            meta: role,
            href: "/settings/team",
            icon: Users,
            iconBg: "bg-secondary text-foreground",
        },
        {
            title: "Security & sessions",
            description: "Change password and review active logins across devices.",
            meta: "Account",
            href: "/settings/security",
            icon: Shield,
            iconBg: "bg-rose-50 text-rose-700",
        },
    ];

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Settings
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    Manage your business profile, receiving accounts, and workspace
                    security.
                </p>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
                {/* Left: 2-Column Settings Hub Grid */}
                <div className="grid gap-3.5 sm:grid-cols-2 lg:col-span-8">
                    {sections.map((item) => {
                        const Icon = item.icon;
                        return (
                            <Link
                                key={item.title}
                                href={item.href}
                                className="editorial-card group flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/20"
                            >
                                <div>
                                    <div className="flex items-center justify-between">
                                        <span
                                            className={`flex h-9 w-9 items-center justify-center rounded-full ${item.iconBg}`}
                                        >
                                            <Icon className="h-4 w-4" />
                                        </span>
                                        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                            {item.meta}
                                        </span>
                                    </div>

                                    <h2 className="mt-4 text-sm font-semibold text-foreground">
                                        {item.title}
                                    </h2>
                                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                        {item.description}
                                    </p>
                                </div>

                                <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent-foreground">
                                    Manage
                                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                                </span>
                            </Link>
                        );
                    })}
                </div>

                {/* Right: Store Link & Defaults */}
                <aside className="space-y-4 lg:col-span-4">
                    <div className="editorial-card rounded-2xl border border-border bg-card p-5">
                        <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold text-foreground">
                                Storefront link
                            </p>
                            <a
                                href={storefrontUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                                Open
                                <ExternalLink className="h-3 w-3" />
                            </a>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Share this in your bio or DMs so customers can place orders
                            directly.
                        </p>
                        <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/60 py-1.5 pl-3 pr-1.5">
                            <span className="truncate font-mono text-xs text-foreground">
                                {displayUrl}
                            </span>
                            <StorefrontCopyButton url={storefrontUrl} />
                        </div>
                    </div>

                    <div className="editorial-card rounded-2xl border border-border bg-card p-5">
                        <p className="text-sm font-semibold text-foreground">
                            Workspace defaults
                        </p>
                        <dl className="mt-3.5 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between">
                                <dt className="text-muted-foreground">Next order code</dt>
                                <dd className="font-mono font-medium text-foreground">
                                    {vendor.orderPrefix}-{vendor.nextOrderSeq}
                                </dd>
                            </div>
                            <div className="flex items-center justify-between">
                                <dt className="text-muted-foreground">Currency</dt>
                                <dd className="font-mono font-medium text-foreground">
                                    {vendor.currency}
                                </dd>
                            </div>
                            <div className="flex items-center justify-between">
                                <dt className="text-muted-foreground">Expense categories</dt>
                                <dd className="font-mono font-medium text-foreground">
                                    {overview.spendCategoriesCount}
                                </dd>
                            </div>
                        </dl>
                    </div>
                </aside>
            </div>
        </div>
    );
}