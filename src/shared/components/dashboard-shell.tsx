"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import {
    Boxes,
    ChevronDown,
    ExternalLink,
    Home,
    LayoutDashboard,
    LogOut,
    Menu,
    Package,
    Plus,
    Settings,
    ShoppingBag,
    Users,
} from "lucide-react";
import { signOut } from "@/shared/auth/auth-client";
import { clearActiveVendorCookieAction } from "@/shared/auth/actions";
import { cn } from "@/shared/lib/utils";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from "@/shared/components/ui/sheet";

type NavItem = {
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
};

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
    {
        title: "Your business",
        items: [{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard }],
    },
    {
        title: "Sell and manage",
        items: [
            { label: "Orders", href: "/orders", icon: ShoppingBag },
            { label: "Customers", href: "/customers", icon: Users },
            { label: "My items", href: "/products", icon: Package },
            { label: "Stock", href: "/inventory", icon: Boxes },
        ],
    },
    {
        title: "Account",
        items: [{ label: "Settings", href: "/settings", icon: Settings }],
    },
];

type DashboardShellProps = {
    vendor: {
        id: string;
        businessName: string;
        slug: string;
    };
    user: {
        name: string;
        email: string;
    };
    role: "OWNER" | "STAFF" | "ACCOUNTANT";
    children: React.ReactNode;
};

function getInitials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("");
}

export function DashboardShell({
    vendor,
    user,
    role,
    children,
}: DashboardShellProps) {
    const pathname = usePathname();
    const [menuOpen, setMenuOpen] = useState(false);
    const [quickAddOpen, setQuickAddOpen] = useState(false);
    const [isSigningOut, setIsSigningOut] = useState(false);
    const touchStart = useRef<{ x: number; y: number } | null>(null);

    async function handleSignOut() {
        setIsSigningOut(true);
        try {
            await Promise.all([signOut(), clearActiveVendorCookieAction()]);
            window.location.replace("/login");
        } catch {
            toast.error("Could not sign out. Please try again.");
            setIsSigningOut(false);
        }
    }

    function isRouteActive(href: string) {
        return (
            pathname === href ||
            (href !== "/dashboard" && pathname.startsWith(`${href}/`))
        );
    }

    function renderNavLinks(onNavigate?: () => void) {
        return (
            <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-5">
                {NAV_GROUPS.map((group) => (
                    <div key={group.title} className="space-y-1">
                        <p className="px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
                            {group.title}
                        </p>
                        <div className="space-y-0.5">
                            {group.items.map((item) => {
                                const active = isRouteActive(item.href);
                                const Icon = item.icon;

                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        onClick={onNavigate}
                                        className={cn(
                                            "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                                            active
                                                ? "bg-secondary text-foreground"
                                                : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                                        )}
                                    >
                                        <Icon
                                            className={cn(
                                                "h-4 w-4 shrink-0",
                                                active
                                                    ? "text-accent-foreground"
                                                    : "text-muted-foreground/80",
                                            )}
                                        />
                                        <span>{item.label}</span>
                                    </Link>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </nav>
        );
    }

    const businessInitials = getInitials(vendor.businessName);

    return (
        <div
            className="min-h-dvh overflow-x-clip bg-background"
            onTouchStart={(event) => {
                const touch = event.touches[0];
                if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
            }}
            onTouchEnd={(event) => {
                const start = touchStart.current;
                const touch = event.changedTouches[0];
                touchStart.current = null;
                if (!start || !touch) return;
                const dx = touch.clientX - start.x;
                if (Math.abs(touch.clientY - start.y) > 70) return;
                if (!menuOpen && start.x <= 24 && dx > 80) setMenuOpen(true);
            }}
        >
            {/* Desktop Sidebar */}
            <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
                <div className="flex h-16 items-center gap-3 border-b border-sidebar-border px-4">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-xs font-semibold tracking-tight text-background">
                        {businessInitials}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold tracking-tight text-foreground">
                            {vendor.businessName}
                        </p>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold tracking-tight text-foreground">
                                {vendor.businessName}
                            </p>
                            <a
                                href={`/${vendor.slug}`}
                                target="_blank"
                                rel="noreferrer"
                                title="Open live storefront"
                                className="inline-flex max-w-full items-center gap-1 truncate font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground hover:underline"
                            >
                                <span className="truncate">/{vendor.slug}</span>
                                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </a>
                        </div>
                    </div>
                </div>

                {renderNavLinks()}

                <div className="border-t border-sidebar-border px-4 py-3">
                    <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Access</span>
                        <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium text-secondary-foreground">
                            {role}
                        </span>
                    </div>
                </div>
            </aside>

            {/* Main Column */}
            <div className="flex min-h-dvh min-w-0 flex-col lg:pl-60">
                {/* Top Bar */}
                <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur-md sm:h-16 sm:px-8">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-foreground text-[11px] font-semibold text-background lg:hidden">
                            {businessInitials}
                        </div>
                        <div className="min-w-0 lg:hidden">
                            <p className="truncate text-sm font-semibold tracking-tight text-foreground">
                                {vendor.businessName}
                            </p>
                        </div>
                    </div>

                    <DropdownMenu>
                        <DropdownMenuTrigger className="flex cursor-pointer items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-2.5 text-left transition-colors hover:bg-muted/60 focus:outline-none">
                            <Avatar className="h-7 w-7">
                                <AvatarFallback className="bg-secondary text-xs font-medium text-foreground">
                                    {getInitials(user.name)}
                                </AvatarFallback>
                            </Avatar>
                            <span className="hidden max-w-[140px] truncate text-xs font-medium text-foreground sm:inline">
                                {user.name}
                            </span>
                            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            className="w-56 rounded-xl border border-border p-1.5"
                        >
                            <div className="px-2.5 py-2">
                                <p className="truncate text-sm font-medium text-foreground">
                                    {user.name}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    {user.email}
                                </p>
                            </div>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onClick={handleSignOut}
                                disabled={isSigningOut}
                                className="cursor-pointer rounded-lg text-destructive focus:text-destructive"
                            >
                                <LogOut className="mr-2 h-4 w-4" />
                                {isSigningOut ? "Signing out..." : "Sign out"}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </header>

                {/* Page Content (extra bottom padding on mobile for fixed tab bar) */}
                <main className="mx-auto w-full min-w-0 max-w-5xl flex-1 px-4 pb-24 pt-5 sm:px-8 sm:pt-8 lg:pb-10">
                    {children}
                </main>
            </div>

            {/* Mobile Fixed Bottom Tab Bar */}
            <nav
                aria-label="Primary mobile navigation"
                className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
            >
                <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
                    <Link
                        href="/dashboard"
                        className={cn(
                            "flex flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium",
                            isRouteActive("/dashboard")
                                ? "text-foreground"
                                : "text-muted-foreground",
                        )}
                    >
                        <Home
                            className={cn(
                                "h-5 w-5",
                                isRouteActive("/dashboard") && "text-accent-foreground",
                            )}
                        />
                        <span>Home</span>
                    </Link>

                    <Link
                        href="/orders"
                        className={cn(
                            "flex flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium",
                            isRouteActive("/orders")
                                ? "text-foreground"
                                : "text-muted-foreground",
                        )}
                    >
                        <ShoppingBag
                            className={cn(
                                "h-5 w-5",
                                isRouteActive("/orders") && "text-accent-foreground",
                            )}
                        />
                        <span>Orders</span>
                    </Link>

                    {/* Center Quick-Add Button */}
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => setQuickAddOpen(true)}
                            aria-label="Quick add"
                            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl bg-foreground text-background shadow-sm transition-transform active:scale-95"
                        >
                            <Plus className="h-5 w-5" />
                        </button>
                    </div>

                    <Link
                        href="/products"
                        className={cn(
                            "flex flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium",
                            isRouteActive("/products")
                                ? "text-foreground"
                                : "text-muted-foreground",
                        )}
                    >
                        <Package
                            className={cn(
                                "h-5 w-5",
                                isRouteActive("/products") && "text-accent-foreground",
                            )}
                        />
                        <span>My items</span>
                    </Link>

                    <button
                        type="button"
                        onClick={() => setMenuOpen(true)}
                        className="flex cursor-pointer flex-col items-center justify-center gap-1 py-1 text-[11px] font-medium text-muted-foreground"
                    >
                        <Menu className="h-5 w-5" />
                        <span>More</span>
                    </button>
                </div>
            </nav>

            {/* Mobile "More" Drawer */}
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
                <SheetContent
                    side="left"
                    className="flex w-72 flex-col p-0"
                    onTouchStart={(event) => {
                        const touch = event.touches[0];
                        if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY };
                    }}
                    onTouchEnd={(event) => {
                        const start = touchStart.current;
                        const touch = event.changedTouches[0];
                        touchStart.current = null;
                        if (
                            start &&
                            touch &&
                            start.x - touch.clientX > 80 &&
                            Math.abs(touch.clientY - start.y) < 70
                        ) {
                            setMenuOpen(false);
                        }
                    }}
                >
                    <SheetHeader className="border-b border-border px-4 py-4 text-left">
                        <SheetTitle className="flex items-center gap-2.5 text-sm font-semibold">
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground text-xs font-semibold text-background">
                                {businessInitials}
                            </span>
                            <span className="truncate">{vendor.businessName}</span>
                        </SheetTitle>
                    </SheetHeader>
                    {renderNavLinks(() => setMenuOpen(false))}
                </SheetContent>
            </Sheet>

            {/* Mobile Center "+" Quick-Add Sheet */}
            <Sheet open={quickAddOpen} onOpenChange={setQuickAddOpen}>
                <SheetContent side="bottom" className="rounded-t-2xl px-5 pb-8 pt-5">
                    <SheetHeader className="mb-4 text-left">
                        <SheetTitle className="text-base font-semibold">
                            Open a section
                        </SheetTitle>
                    </SheetHeader>
                    <div className="grid gap-2.5">
                        <Link
                            href="/orders?new=1"
                            onClick={() => setQuickAddOpen(false)}
                            className="flex items-center gap-3.5 rounded-xl border border-border bg-card p-3.5 active:bg-muted"
                        >
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-foreground text-background">
                                <ShoppingBag className="h-4 w-4" />
                            </span>
                            <div>
                                <p className="text-sm font-medium text-foreground">
                                    New order
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Paste a WhatsApp chat or log a sale in seconds
                                </p>
                            </div>
                        </Link>

                        <Link
                            href="/inventory"
                            onClick={() => setQuickAddOpen(false)}
                            className="flex items-center gap-3.5 rounded-xl border border-border bg-card p-3.5 active:bg-muted"
                        >
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                                <Boxes className="h-4 w-4" />
                            </span>
                            <div>
                                <p className="text-sm font-medium text-foreground">Stock</p>
                                <p className="text-xs text-muted-foreground">
                                    See what you have and what is running low
                                </p>
                            </div>
                        </Link>

                        <Link
                            href="/settings"
                            onClick={() => setQuickAddOpen(false)}
                            className="flex items-center gap-3.5 rounded-xl border border-border bg-card p-3.5 active:bg-muted"
                        >
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-rose-700">
                                <Settings className="h-4 w-4" />
                            </span>
                            <div>
                                <p className="text-sm font-medium text-foreground">
                                    Workspace settings
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Manage your business workspace
                                </p>
                            </div>
                        </Link>

                        <Link
                            href="/products"
                            onClick={() => setQuickAddOpen(false)}
                            className="flex items-center gap-3.5 rounded-xl border border-border bg-card p-3.5 active:bg-muted"
                        >
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                                <Package className="h-4 w-4" />
                            </span>
                            <div>
                                <p className="text-sm font-medium text-foreground">
                                    Add an item
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Add a selling price, what you paid, and your stock count
                                </p>
                            </div>
                        </Link>
                    </div>
                </SheetContent>
            </Sheet>
        </div>
    );
}