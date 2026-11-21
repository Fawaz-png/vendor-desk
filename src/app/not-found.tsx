import Link from "next/link";

export default function NotFound() {
    return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
            <p className="font-mono text-xs font-medium tracking-wider text-muted-foreground">
                404
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                Page not found
            </h1>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
                The page you&apos;re looking for doesn&apos;t exist or hasn&apos;t been
                set up yet.
            </p>
            <Link
                href="/dashboard"
                className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-foreground px-5 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
                Back to Dashboard
            </Link>
        </div>
    );
}