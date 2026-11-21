"use client";

import { useEffect } from "react";
import { AlertCircle, RotateCcw } from "lucide-react";

export default function DashboardError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error("[DASHBOARD_ROUTE_ERROR]", {
            digest: error.digest,
            message: error.message,
        });
    }, [error]);

    return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertCircle className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold tracking-tight text-foreground">
                Couldn&apos;t load this page
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
                There was a temporary issue connecting to the server. Check your
                connection and try again.
            </p>
            {error.digest && (
                <p className="mt-2 font-mono text-xs text-muted-foreground">
                    Ref: {error.digest}
                </p>
            )}
            <button
                type="button"
                onClick={reset}
                className="mt-5 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
                <RotateCcw className="h-4 w-4" />
                Try again
            </button>
        </div>
    );
}