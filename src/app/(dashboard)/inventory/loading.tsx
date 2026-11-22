export default function InventoryLoading() {
    return (
        <div className="animate-pulse space-y-6">
            <div className="flex items-end justify-between gap-4">
                <div className="space-y-2">
                    <div className="h-7 w-36 rounded-lg bg-secondary" />
                    <div className="h-3.5 w-72 rounded bg-secondary" />
                </div>
                <div className="flex gap-2">
                    <div className="h-9 w-28 rounded-lg bg-secondary" />
                    <div className="h-9 w-32 rounded-lg bg-secondary" />
                </div>
            </div>
            <div className="grid gap-3 lg:grid-cols-12">
                <div className="h-32 rounded-2xl bg-foreground/10 lg:col-span-5" />
                <div className="h-32 rounded-2xl border border-border bg-card lg:col-span-7" />
            </div>
            <div className="h-28 rounded-2xl border border-border bg-card" />
            <div className="h-72 rounded-2xl border border-border bg-card" />
        </div>
    );
}
