"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
    AlertCircle,
    ArrowRight,
    Eye,
    EyeOff,
    Loader2,
    Lock,
    Mail,
    User,
} from "lucide-react";
import { signUp } from "@/shared/auth/auth-client";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";

export default function SignUpPage() {
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        const handlePageShow = (e: PageTransitionEvent) => {
            if (e.persisted) setIsLoading(false);
        };
        window.addEventListener("pageshow", handlePageShow);
        return () => window.removeEventListener("pageshow", handlePageShow);
    }, []);

    async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setError(null);

        if (typeof navigator !== "undefined" && !navigator.onLine) {
            setError("You appear to be offline. Check your internet connection.");
            return;
        }

        setIsLoading(true);

        try {
            const { error: authError } = await signUp.email({
                name: name.trim(),
                email: email.trim(),
                password,
            });

            if (authError) {
                const msg =
                    authError.status && authError.status >= 500
                        ? "Could not reach the database server. Check your internet connection and try again."
                        : (authError.message ?? "Could not create account. Try again.");
                setError(msg);
                setIsLoading(false);
                return;
            }

            toast.success("Account created! Let's set up your workspace.");
            window.location.replace("/onboarding");
        } catch {
            setError(
                "Network error. Check your internet connection and try again.",
            );
            setIsLoading(false);
        }
    }

    return (
        <div className="space-y-6">
            <div className="space-y-1.5">
                <h2 className="text-xl font-semibold tracking-tight text-foreground">
                    Create your account
                </h2>
                <p className="text-sm text-muted-foreground">
                    Start with your login details—you&apos;ll set up your business next.
                </p>
            </div>

            {error && (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                    <Label htmlFor="name" className="text-xs font-medium text-foreground">
                        Full name
                    </Label>
                    <div className="relative">
                        <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="name"
                            type="text"
                            required
                            autoComplete="name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Amaka Okafor"
                            className="h-11 rounded-xl border border-border bg-background/60 pl-10 text-sm transition-colors focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                        />
                    </div>
                </div>

                <div className="space-y-1.5">
                    <Label htmlFor="email" className="text-xs font-medium text-foreground">
                        Email address
                    </Label>
                    <div className="relative">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="email"
                            type="email"
                            required
                            autoComplete="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@business.com"
                            className="h-11 rounded-xl border border-border bg-background/60 pl-10 text-sm transition-colors focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                        />
                    </div>
                </div>

                <div className="space-y-1.5">
                    <Label
                        htmlFor="password"
                        className="text-xs font-medium text-foreground"
                    >
                        Password
                    </Label>
                    <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="password"
                            type={showPassword ? "text" : "password"}
                            required
                            minLength={8}
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="At least 8 characters"
                            className="h-11 rounded-xl border border-border bg-background/60 pl-10 pr-11 text-sm transition-colors focus-visible:border-accent-foreground focus-visible:bg-card focus-visible:ring-0"
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                            {showPassword ? (
                                <EyeOff className="h-4 w-4" />
                            ) : (
                                <Eye className="h-4 w-4" />
                            )}
                        </button>
                    </div>
                </div>

                <button
                    type="submit"
                    disabled={isLoading}
                    className="mt-2 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isLoading ? (
                        <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Creating account...
                        </>
                    ) : (
                        <>
                            Continue
                            <ArrowRight className="h-4 w-4" />
                        </>
                    )}
                </button>
            </form>

            <p className="text-center text-sm text-muted-foreground">
                Already have an account?{" "}
                <Link
                    href="/login"
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                    Sign in
                </Link>
            </p>
        </div>
    );
}