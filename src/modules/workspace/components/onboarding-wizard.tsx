"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    Check,
    CheckCircle2,
    ChevronDown,
    Globe,
    Hash,
    Layers,
    Loader2,
    LogOut,
    Search,
    ShieldCheck,
    XCircle,
} from "lucide-react";
import {
    createWorkspaceAction,
    type CreateWorkspaceActionState,
} from "../action";
import {
    checkSlugAvailabilityAction,
    resolveBankAccountAction,
} from "../onboarding-helpers";
import { signOut } from "@/shared/auth/auth-client";
import { clearActiveVendorCookieAction } from "@/shared/auth/actions";
import { slugify } from "@/shared/lib/slugify";
import type { BankInstitution } from "@/shared/lib/banks";
import { SPRING_SMOOTH, SPRING_SNAPPY } from "@/shared/lib/motion";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { NairaInput } from "@/shared/components/naira-input";

const INITIAL_STATE: CreateWorkspaceActionState = {};

const BUSINESS_CATEGORIES = [
    "Beauty & Cosmetics",
    "Fashion & Apparel",
    "Food & Catering",
    "Electronics & Gadgets",
    "Home & Lifestyle",
    "Services & Agency",
    "Other",
];

const SALES_CHANNELS = [
    { id: "WhatsApp", label: "WhatsApp" },
    { id: "Instagram", label: "Instagram" },
    { id: "TikTok", label: "TikTok" },
    { id: "Storefront", label: "Order Link" },
    { id: "Walk-in", label: "Walk-in" },
];

const STEP_META = [
    {
        num: 1 as const,
        short: "Business",
        subtitle: "Name your business and claim your storefront link.",
    },
    {
        num: 2 as const,
        short: "Channels",
        subtitle: "Select where your customers usually place orders.",
    },
    {
        num: 3 as const,
        short: "Account",
        subtitle: "Add the account where customers send payments.",
    },
];

function suggestPrefix(name: string): string {
    const words = name
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, "")
        .split(/\s+/)
        .filter(Boolean);
    if (words.length === 0) return "ORD";
    if (words.length === 1) return words[0].slice(0, 3) || "ORD";
    return words
        .slice(0, 3)
        .map((w) => w[0])
        .join("");
}

function getBankMonogram(name: string): string {
    const words = name
        .replace(/[^a-zA-Z0-9\s]/g, "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (words.length === 0) return "BK";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

type OnboardingWizardProps = {
    userName: string;
    userEmail: string;
    banks: BankInstitution[];
};

export function OnboardingWizard({
    userName,
    userEmail,
    banks = [],
}: OnboardingWizardProps) {
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [direction, setDirection] = useState<1 | -1>(1);

    const [state, formAction, isPending] = useActionState(
        async (
            prevState: CreateWorkspaceActionState,
            formData: FormData,
        ): Promise<CreateWorkspaceActionState> => {
            const result = await createWorkspaceAction(prevState, formData);
            if (result?.fieldErrors?.businessName || result?.fieldErrors?.slug) {
                setDirection(-1);
                setStep(1);
            }
            if (result?.error) {
                toast.error(result.error);
            }
            return result ?? {};
        },
        INITIAL_STATE,
    );

    // Step 1
    const [businessName, setBusinessName] = useState("");
    const [slug, setSlug] = useState("");
    const [slugTouched, setSlugTouched] = useState(false);
    const [orderPrefix, setOrderPrefix] = useState("ORD");
    const [prefixTouched, setPrefixTouched] = useState(false);
    const [businessCategory, setBusinessCategory] = useState("");
    const [slugCheck, setSlugCheck] = useState<{
        slug: string;
        status: "available" | "taken";
        message: string;
    } | null>(null);

    // Step 2
    const [selectedChannels, setSelectedChannels] = useState<string[]>([
        "WhatsApp",
        "Instagram",
        "Storefront",
    ]);
    const [whatsappNumber, setWhatsappNumber] = useState("");
    const [instagramHandle, setInstagramHandle] = useState("");

    // Step 3
    const [selectedBank, setSelectedBank] = useState<BankInstitution | null>(
        null,
    );
    const [bankDropdownOpen, setBankDropdownOpen] = useState(false);
    const [bankSearch, setBankSearch] = useState("");
    const [accountNumber, setAccountNumber] = useState("");
    const [accountName, setAccountName] = useState("");
    const [openingBalanceKobo, setOpeningBalanceKobo] = useState<number | null>(
        null,
    );
    const [resolveResult, setResolveResult] = useState<{
        key: string;
        status: "verified" | "manual" | "error";
        message: string;
    } | null>(null);

    const [stepError, setStepError] = useState<string | null>(null);
    const [isSigningOut, setIsSigningOut] = useState(false);
    const bankPickerRef = useRef<HTMLDivElement>(null);

    const cleanSlug = slug.trim().toLowerCase();
    const slugStatus: "idle" | "checking" | "available" | "taken" =
        cleanSlug.length < 3
            ? "idle"
            : slugCheck?.slug === cleanSlug
              ? slugCheck.status
              : "checking";
    const slugMessage =
        slugCheck?.slug === cleanSlug ? slugCheck.message : null;

    const resolveKey =
        selectedBank && accountNumber.length === 10
            ? `${selectedBank.code}:${accountNumber}`
            : null;

    const resolveState:
        | "idle"
        | "resolving"
        | "verified"
        | "manual"
        | "error" = !resolveKey
        ? "idle"
        : resolveResult?.key === resolveKey
          ? resolveResult.status
          : "resolving";

    const resolveMessage = !resolveKey
        ? null
        : resolveResult?.key === resolveKey
          ? resolveResult.message
          : "Verifying account name...";

    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (
                bankPickerRef.current &&
                !bankPickerRef.current.contains(e.target as Node)
            ) {
                setBankDropdownOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    useEffect(() => {
        if (cleanSlug.length < 3) return;

        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                const res = await checkSlugAvailabilityAction(cleanSlug);
                if (cancelled) return;
                setSlugCheck({
                    slug: cleanSlug,
                    status: res.available ? "available" : "taken",
                    message: res.available
                        ? "Available"
                        : (res.reason ?? "Already taken"),
                });
            } catch {
                // Ignore transient network hiccups during live typing
            }
        }, 350);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [cleanSlug]);

    useEffect(() => {
        if (!selectedBank || accountNumber.length !== 10 || !resolveKey) return;

        let cancelled = false;
        resolveBankAccountAction(selectedBank.code, accountNumber).then((res) => {
            if (cancelled) return;
            if (res.status === "verified") {
                setAccountName(res.accountName);
                setResolveResult({
                    key: resolveKey,
                    status: "verified",
                    message: "Account holder verified",
                });
            } else if (res.status === "manual_required") {
                setResolveResult({
                    key: resolveKey,
                    status: "manual",
                    message: res.message,
                });
            } else {
                setResolveResult({
                    key: resolveKey,
                    status: "error",
                    message: res.message,
                });
            }
        });

        return () => {
            cancelled = true;
        };
    }, [selectedBank, accountNumber, resolveKey]);

    const filteredBanks = useMemo(() => {
        const safeBanks = Array.isArray(banks) ? banks : [];
        const q = bankSearch.trim().toLowerCase();
        if (!q) return safeBanks;
        return safeBanks.filter((b) => b.name.toLowerCase().includes(q));
    }, [bankSearch, banks]);

    function handleBusinessNameChange(value: string) {
        setBusinessName(value);
        if (!slugTouched) setSlug(slugify(value));
        if (!prefixTouched) setOrderPrefix(suggestPrefix(value));
    }

    function handleSlugChange(value: string) {
        setSlugTouched(true);
        setSlug(value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
    }

    function handlePrefixChange(value: string) {
        setPrefixTouched(true);
        setOrderPrefix(
            value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "")
                .slice(0, 6),
        );
    }

    function toggleChannel(id: string) {
        setSelectedChannels((prev) =>
            prev.includes(id)
                ? prev.length > 1
                    ? prev.filter((c) => c !== id)
                    : prev
                : [...prev, id],
        );
    }

    function handleNextStep() {
        setStepError(null);
        if (step === 1) {
            if (businessName.trim().length < 2) {
                setStepError("Enter your business name (at least 2 characters).");
                return;
            }
            if (slug.trim().length < 3) {
                setStepError("Choose a storefront link (at least 3 characters).");
                return;
            }
            if (slugStatus === "taken") {
                setStepError("That storefront link is already taken. Try another one.");
                return;
            }
            setDirection(1);
            setStep(2);
            return;
        }

        if (step === 2) {
            setDirection(1);
            setStep(3);
        }
    }

    function handlePrevStep() {
        setStepError(null);
        setDirection(-1);
        setStep((prev) => (prev === 3 ? 2 : 1));
    }

    async function handleSignOut() {
        setIsSigningOut(true);
        try {
            await Promise.all([signOut(), clearActiveVendorCookieAction()]);
            window.location.replace("/login");
        } catch {
            toast.error("Could not sign out. Try again.");
            setIsSigningOut(false);
        }
    }

    const firstName = userName.trim().split(/\s+/)[0] || "there";
    const appUrl =
        process.env.NEXT_PUBLIC_APP_URL?.replace(/^https?:\/\//, "") ??
        "vendordesk.app";
    const currentStepMeta = STEP_META[step - 1];

    return (
        <div className="min-h-screen bg-background">
            {/* Minimal Sticky Top Bar */}
            <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
                <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4 sm:h-16 sm:px-6">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-foreground text-background">
                            <Layers className="h-4 w-4 stroke-[2.2]" />
                        </div>
                        <span className="text-sm font-semibold tracking-tight text-foreground">
                            VendorDesk
                        </span>
                    </div>

                    <div className="flex items-center gap-3">
                        <span className="hidden text-xs text-muted-foreground sm:inline">
                            {userEmail}
                        </span>
                        <button
                            type="button"
                            onClick={handleSignOut}
                            disabled={isSigningOut}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                            <LogOut className="h-3.5 w-3.5" />
                            {isSigningOut ? "Signing out..." : "Sign out"}
                        </button>
                    </div>
                </div>
            </header>

            <main className="mx-auto max-w-lg px-4 py-8 sm:px-6 sm:py-12">
                {/* Heading + Quiet 3-Step Progress */}
                <div className="mb-7 space-y-5">
                    <div>
                        <p className="text-xs font-medium text-muted-foreground">
                            Step {step} of 3 · {currentStepMeta.short}
                        </p>
                        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
                            Welcome, {firstName}
                        </h1>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {currentStepMeta.subtitle}
                        </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                        {STEP_META.map((item) => (
                            <div key={item.num} className="space-y-1.5">
                                <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                                    <motion.div
                                        initial={false}
                                        animate={{ width: step >= item.num ? "100%" : "0%" }}
                                        transition={SPRING_SNAPPY}
                                        className={`h-full rounded-full ${step > item.num ? "bg-success" : "bg-foreground"
                                            }`}
                                    />
                                </div>
                                <p
                                    className={`text-[11px] font-medium ${step >= item.num
                                        ? "text-foreground"
                                        : "text-muted-foreground/70"
                                        }`}
                                >
                                    {item.num}. {item.short}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Clean Editorial Form Card */}
                <div className="editorial-card rounded-2xl border border-border bg-card p-6 sm:p-8">
                    {(stepError || state.error) && (
                        <div
                            role="alert"
                            className="mb-5 flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
                        >
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            <span>{stepError ?? state.error}</span>
                        </div>
                    )}

                    <form
                        action={formAction}
                        onSubmit={(e) => {
                            if (step < 3) {
                                e.preventDefault();
                                handleNextStep();
                                return;
                            }
                            if (
                                selectedBank &&
                                accountNumber.length > 0 &&
                                accountNumber.length !== 10
                            ) {
                                e.preventDefault();
                                setStepError("Account numbers must be exactly 10 digits.");
                            }
                        }}
                    >
                        {/* Hidden mirrors so every step submits cleanly */}
                        <input type="hidden" name="businessName" value={businessName} />
                        <input type="hidden" name="slug" value={slug} />
                        <input
                            type="hidden"
                            name="orderPrefix"
                            value={orderPrefix || "ORD"}
                        />
                        <input
                            type="hidden"
                            name="businessCategory"
                            value={businessCategory}
                        />
                        <input
                            type="hidden"
                            name="selectedChannels"
                            value={JSON.stringify(selectedChannels)}
                        />
                        <input type="hidden" name="whatsappNumber" value={whatsappNumber} />
                        <input
                            type="hidden"
                            name="instagramHandle"
                            value={instagramHandle}
                        />
                        <input
                            type="hidden"
                            name="bankName"
                            value={selectedBank?.name ?? ""}
                        />
                        <input
                            type="hidden"
                            name="accountType"
                            value={selectedBank?.type ?? "BANK"}
                        />
                        <input type="hidden" name="accountNumber" value={accountNumber} />
                        <input type="hidden" name="accountName" value={accountName} />
                        <input
                            type="hidden"
                            name="openingBalanceNaira"
                            value={
                                openingBalanceKobo === null
                                    ? "0"
                                    : (openingBalanceKobo / 100).toFixed(2)
                            }
                        />

                        <AnimatePresence mode="wait" initial={false}>
                            {/* STEP 1: BUSINESS */}
                            {step === 1 && (
                                <motion.div
                                    key="step-1"
                                    initial={{ opacity: 0, x: direction * 16 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: direction * -16 }}
                                    transition={SPRING_SMOOTH}
                                    className="space-y-5"
                                >
                                    <div className="space-y-1.5">
                                        <Label htmlFor="businessName" className="text-xs font-medium">
                                            Business name
                                        </Label>
                                        <Input
                                            id="businessName"
                                            type="text"
                                            required
                                            value={businessName}
                                            onChange={(e) => handleBusinessNameChange(e.target.value)}
                                            placeholder="e.g. Kayel Cosmetics"
                                            className="h-11 rounded-xl border border-border bg-background/60 text-sm focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                        />
                                        {state.fieldErrors?.businessName && (
                                            <p className="text-xs text-destructive">
                                                {state.fieldErrors.businessName[0]}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <div className="flex items-center justify-between">
                                            <Label htmlFor="slug" className="text-xs font-medium">
                                                Storefront link
                                            </Label>
                                            {slugStatus === "checking" && (
                                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                                    <Loader2 className="h-3 w-3 animate-spin" />
                                                    Checking
                                                </span>
                                            )}
                                            {slugStatus === "available" && (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                                    {slugMessage}
                                                </span>
                                            )}
                                            {slugStatus === "taken" && (
                                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-destructive">
                                                    <XCircle className="h-3.5 w-3.5" />
                                                    {slugMessage}
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center overflow-hidden rounded-xl border border-border bg-background/60 transition-colors focus-within:border-accent-foreground focus-within:bg-card">
                                            <span className="flex items-center gap-1.5 border-r border-border bg-muted/70 px-3 py-2.5 font-mono text-xs text-muted-foreground">
                                                <Globe className="h-3.5 w-3.5" />
                                                {appUrl}/
                                            </span>
                                            <input
                                                id="slug"
                                                type="text"
                                                required
                                                value={slug}
                                                onChange={(e) => handleSlugChange(e.target.value)}
                                                placeholder="your-business"
                                                className="h-11 w-full bg-transparent px-3 font-mono text-sm text-foreground outline-none placeholder:text-muted-foreground"
                                            />
                                        </div>
                                        {state.fieldErrors?.slug && (
                                            <p className="text-xs text-destructive">
                                                {state.fieldErrors.slug[0]}
                                            </p>
                                        )}
                                    </div>

                                    <div className="space-y-1.5">
                                        <div className="flex items-center justify-between">
                                            <Label htmlFor="orderPrefix" className="text-xs font-medium">
                                                Order code prefix
                                            </Label>
                                            <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-[11px] text-foreground">
                                                {orderPrefix || "ORD"}-1001
                                            </span>
                                        </div>
                                        <div className="relative">
                                            <Hash className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                            <Input
                                                id="orderPrefix"
                                                type="text"
                                                maxLength={6}
                                                value={orderPrefix}
                                                onChange={(e) => handlePrefixChange(e.target.value)}
                                                placeholder="ORD"
                                                className="h-11 rounded-xl border border-border bg-background/60 pl-10 font-mono text-sm uppercase focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <Label className="text-xs font-medium">
                                            Category{" "}
                                            <span className="font-normal text-muted-foreground">
                                                (optional)
                                            </span>
                                        </Label>
                                        <div className="flex flex-wrap gap-2">
                                            {BUSINESS_CATEGORIES.map((cat) => {
                                                const selected = businessCategory === cat;
                                                return (
                                                    <button
                                                        key={cat}
                                                        type="button"
                                                        onClick={() =>
                                                            setBusinessCategory(selected ? "" : cat)
                                                        }
                                                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${selected
                                                            ? "border-foreground bg-foreground text-background"
                                                            : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                                                            }`}
                                                    >
                                                        {selected && <Check className="h-3 w-3" />}
                                                        {cat}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="pt-2">
                                        <button
                                            type="button"
                                            onClick={handleNextStep}
                                            className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90"
                                        >
                                            Continue
                                            <ArrowRight className="h-4 w-4" />
                                        </button>
                                    </div>
                                </motion.div>
                            )}

                            {/* STEP 2: CHANNELS */}
                            {step === 2 && (
                                <motion.div
                                    key="step-2"
                                    initial={{ opacity: 0, x: direction * 16 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: direction * -16 }}
                                    transition={SPRING_SMOOTH}
                                    className="space-y-5"
                                >
                                    <div className="space-y-2">
                                        <Label className="text-xs font-medium">
                                            Sales channels
                                        </Label>
                                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                                            {SALES_CHANNELS.map((ch) => {
                                                const active = selectedChannels.includes(ch.id);
                                                return (
                                                    <button
                                                        key={ch.id}
                                                        type="button"
                                                        onClick={() => toggleChannel(ch.id)}
                                                        className={`flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${active
                                                            ? "border-foreground bg-foreground text-background"
                                                            : "border-border bg-background/60 text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                                                            }`}
                                                    >
                                                        <span>{ch.label}</span>
                                                        {active && <Check className="h-3.5 w-3.5" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <div className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label
                                                htmlFor="whatsappNumber"
                                                className="text-xs font-medium"
                                            >
                                                WhatsApp number
                                            </Label>
                                            <Input
                                                id="whatsappNumber"
                                                type="tel"
                                                value={whatsappNumber}
                                                onChange={(e) => setWhatsappNumber(e.target.value)}
                                                placeholder="0801 234 5678"
                                                className="h-11 rounded-xl border border-border bg-background/60 font-mono text-sm focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                            />
                                        </div>

                                        <div className="space-y-1.5">
                                            <Label
                                                htmlFor="instagramHandle"
                                                className="text-xs font-medium"
                                            >
                                                Instagram handle
                                            </Label>
                                            <Input
                                                id="instagramHandle"
                                                type="text"
                                                value={instagramHandle}
                                                onChange={(e) => setInstagramHandle(e.target.value)}
                                                placeholder="@yourbusiness"
                                                className="h-11 rounded-xl border border-border bg-background/60 text-sm focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                            />
                                        </div>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Optional. These details appear on customer receipts and your
                                        storefront contact button.
                                    </p>

                                    <div className="flex items-center gap-3 pt-2">
                                        <button
                                            type="button"
                                            onClick={handlePrevStep}
                                            className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                        >
                                            <ArrowLeft className="h-4 w-4" />
                                            Back
                                        </button>

                                        <button
                                            type="button"
                                            onClick={handleNextStep}
                                            className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90"
                                        >
                                            Continue
                                            <ArrowRight className="h-4 w-4" />
                                        </button>
                                    </div>
                                </motion.div>
                            )}

                            {/* STEP 3: RECEIVING ACCOUNT */}
                            {step === 3 && (
                                <motion.div
                                    key="step-3"
                                    initial={{ opacity: 0, x: direction * 16 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: direction * -16 }}
                                    transition={SPRING_SMOOTH}
                                    className="space-y-5"
                                >
                                    {/* Searchable Institution Picker with Circular Monograms */}
                                    <div className="space-y-1.5" ref={bankPickerRef}>
                                        <Label className="text-xs font-medium">
                                            Bank / Institution{" "}
                                            <span className="font-normal text-muted-foreground">
                                                (optional)
                                            </span>
                                        </Label>
                                        <div className="relative">
                                            <button
                                                type="button"
                                                onClick={() => setBankDropdownOpen((o) => !o)}
                                                className="flex h-11 w-full cursor-pointer items-center justify-between rounded-xl border border-border bg-background/60 px-3 text-left text-sm transition-colors hover:border-foreground/30 focus:border-accent-foreground focus:bg-card focus:outline-none"
                                            >
                                                {selectedBank ? (
                                                    <span className="flex items-center gap-2.5 truncate font-medium text-foreground">
                                                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-foreground">
                                                            {getBankMonogram(selectedBank.name)}
                                                        </span>
                                                        <span className="truncate">{selectedBank.name}</span>
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-foreground">
                                                        Select an institution
                                                    </span>
                                                )}
                                                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                                            </button>

                                            {bankDropdownOpen && (
                                                <div className="absolute left-0 right-0 top-12 z-40 overflow-hidden rounded-xl border border-border bg-card shadow-lg">
                                                    <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
                                                        <Search className="h-4 w-4 text-muted-foreground" />
                                                        <input
                                                            type="text"
                                                            autoFocus
                                                            value={bankSearch}
                                                            onChange={(e) => setBankSearch(e.target.value)}
                                                            onKeyDown={(e) => {
                                                                if (e.key === "Enter") {
                                                                    e.preventDefault();
                                                                    if (filteredBanks.length > 0) {
                                                                        setSelectedBank(filteredBanks[0]);
                                                                        setBankDropdownOpen(false);
                                                                        setBankSearch("");
                                                                    }
                                                                } else if (e.key === "Escape") {
                                                                    e.preventDefault();
                                                                    setBankDropdownOpen(false);
                                                                }
                                                            }}
                                                            placeholder="Search institutions..."
                                                            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                                                        />
                                                    </div>
                                                    <div className="max-h-56 overflow-y-auto p-1.5">
                                                        {filteredBanks.length === 0 ? (
                                                            <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                                                                No matching institution found.
                                                            </p>
                                                        ) : (
                                                            filteredBanks.map((bank) => {
                                                                const isPicked =
                                                                    selectedBank?.code === bank.code;
                                                                return (
                                                                    <button
                                                                        key={bank.code}
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setSelectedBank(bank);
                                                                            setBankDropdownOpen(false);
                                                                            setBankSearch("");
                                                                        }}
                                                                        className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${isPicked
                                                                            ? "bg-secondary font-medium text-foreground"
                                                                            : "text-foreground/90 hover:bg-muted/70"
                                                                            }`}
                                                                    >
                                                                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-foreground">
                                                                            {getBankMonogram(bank.name)}
                                                                        </span>
                                                                        <span className="flex-1 truncate">
                                                                            {bank.name}
                                                                        </span>
                                                                        {isPicked && (
                                                                            <Check className="h-3.5 w-3.5 shrink-0 text-accent-foreground" />
                                                                        )}
                                                                    </button>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Account Number & Verified Account Name */}
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between">
                                                <Label
                                                    htmlFor="accountNumber"
                                                    className="text-xs font-medium"
                                                >
                                                    Account number
                                                </Label>
                                                <span
                                                    className={`font-mono text-[11px] ${accountNumber.length === 10
                                                        ? "font-medium text-success"
                                                        : "text-muted-foreground"
                                                        }`}
                                                >
                                                    {accountNumber.length}/10
                                                </span>
                                            </div>
                                            <Input
                                                id="accountNumber"
                                                type="text"
                                                inputMode="numeric"
                                                maxLength={10}
                                                value={accountNumber}
                                                onChange={(e) =>
                                                    setAccountNumber(
                                                        e.target.value.replace(/\D/g, "").slice(0, 10),
                                                    )
                                                }
                                                placeholder="0123456789"
                                                className="h-11 rounded-xl border border-border bg-background/60 font-mono text-sm tracking-wider focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                            />
                                        </div>

                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between">
                                                <Label
                                                    htmlFor="accountName"
                                                    className="text-xs font-medium"
                                                >
                                                    Account name
                                                </Label>
                                                {resolveState === "resolving" && (
                                                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                                        <Loader2 className="h-3 w-3 animate-spin" />
                                                        Checking
                                                    </span>
                                                )}
                                                {resolveState === "verified" && (
                                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                                                        <ShieldCheck className="h-3.5 w-3.5" />
                                                        Verified
                                                    </span>
                                                )}
                                            </div>
                                            <Input
                                                id="accountName"
                                                type="text"
                                                value={accountName}
                                                onChange={(e) => setAccountName(e.target.value)}
                                                placeholder={businessName || "Account holder name"}
                                                className="h-11 rounded-xl border border-border bg-background/60 text-sm focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                            />
                                        </div>
                                    </div>

                                    {resolveMessage && (
                                        <p
                                            className={`text-xs ${resolveState === "error"
                                                ? "text-destructive"
                                                : resolveState === "verified"
                                                    ? "font-medium text-success"
                                                    : "text-muted-foreground"
                                                }`}
                                        >
                                            {resolveMessage}
                                        </p>
                                    )}

                                    {/* Current Balance */}
                                    <div className="space-y-1.5">
                                        <Label
                                            htmlFor="openingBalanceNaira"
                                            className="text-xs font-medium"
                                        >
                                            Current balance (₦){" "}
                                            <span className="font-normal text-muted-foreground">
                                                (optional)
                                            </span>
                                        </Label>
                                        <NairaInput
                                            id="openingBalanceNaira"
                                            name="openingBalanceNaira"
                                            valueKobo={openingBalanceKobo}
                                            onChangeKobo={setOpeningBalanceKobo}
                                            placeholder="0.00"
                                            className="money h-11 rounded-xl border border-border bg-background/60 text-sm focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                                        />
                                        <p className="text-xs text-muted-foreground">
                                            Enter what is in this account today so your balance
                                            matches your bank app, or leave at ₦0 to start fresh.
                                        </p>
                                        {state.fieldErrors?.openingBalanceNaira && (
                                            <p className="text-xs text-destructive">
                                                {state.fieldErrors.openingBalanceNaira[0]}
                                            </p>
                                        )}
                                    </div>

                                    {/* Actions */}
                                    <div className="flex items-center gap-3 pt-2">
                                        <button
                                            type="button"
                                            onClick={handlePrevStep}
                                            disabled={isPending}
                                            className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                                        >
                                            <ArrowLeft className="h-4 w-4" />
                                            Back
                                        </button>

                                        <button
                                            type="submit"
                                            disabled={isPending}
                                            className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {isPending ? (
                                                <>
                                                    <Loader2 className="h-4 w-4 animate-spin" />
                                                    Creating workspace...
                                                </>
                                            ) : (
                                                <>
                                                    Finish setup
                                                    <ArrowRight className="h-4 w-4" />
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </form>
                </div>
            </main>
        </div>
    );
}