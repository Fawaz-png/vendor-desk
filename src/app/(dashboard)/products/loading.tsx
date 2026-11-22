export default function ProductsLoading() {
    return (
        <div className="animate-pulse space-y-6">
            <div className="flex items-end justify-between gap-4">
                <div className="space-y-2">
                    <div className="h-7 w-36 rounded-lg bg-secondary" />
                    <div className="h-3.5 w-64 rounded bg-secondary" />
                </div>
                <div className="flex gap-2">
                    <div className="h-9 w-24 rounded-lg bg-secondary" />
                    <div className="h-9 w-28 rounded-lg bg-secondary" />
                </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-12">
                <div className="h-44 rounded-2xl bg-foreground/10 lg:col-span-7" />
                <div className="h-44 rounded-2xl border border-border bg-card lg:col-span-5" />
            </div>

            <div className="h-24 rounded-2xl border border-border bg-card" />
            <div className="h-72 rounded-2xl border border-border bg-card" />
        </div>
    );
}
