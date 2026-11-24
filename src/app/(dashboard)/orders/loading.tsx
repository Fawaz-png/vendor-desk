export default function OrdersLoading() {
    return (
        <div className="space-y-5 animate-pulse">
            <div className="flex items-center justify-between gap-3">
                <div className="space-y-2">
                    <div className="h-7 w-28 rounded-lg bg-muted" />
                    <div className="h-4 w-64 rounded bg-muted" />
                </div>
                <div className="h-9 w-28 rounded-lg bg-muted" />
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                    <div
                        key={i}
                        className="h-24 rounded-xl border border-border bg-card p-4"
                    >
                        <div className="h-3 w-20 rounded bg-muted" />
                        <div className="mt-3 h-6 w-24 rounded bg-muted" />
                    </div>
                ))}
            </div>

            <div className="h-10 w-full rounded-lg bg-muted" />

            <div className="space-y-2.5">
                {Array.from({ length: 5 }).map((_, i) => (
                    <div
                        key={i}
                        className="h-20 rounded-xl border border-border bg-card"
                    />
                ))}
            </div>
        </div>
    );
}