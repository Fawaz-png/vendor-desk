export default function OrderDetailLoading() {
    return (
        <div className="space-y-5 animate-pulse">
            <div className="space-y-2">
                <div className="h-4 w-28 rounded bg-muted" />
                <div className="h-7 w-48 rounded-lg bg-muted" />
                <div className="h-3.5 w-56 rounded bg-muted" />
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="space-y-5 lg:col-span-2">
                    <div className="h-56 rounded-xl border border-border bg-card" />
                    <div className="h-40 rounded-xl border border-border bg-card" />
                </div>
                <div className="space-y-5">
                    <div className="h-64 rounded-xl border border-border bg-card" />
                    <div className="h-28 rounded-xl border border-border bg-card" />
                </div>
            </div>
        </div>
    );
}