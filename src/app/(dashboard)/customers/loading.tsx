export default function CustomersLoading() {
    return (
        <div className="space-y-5 animate-pulse">
            <div className="h-8 w-36 rounded-lg bg-muted" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                    <div
                        key={i}
                        className="h-24 rounded-xl border border-border bg-card"
                    />
                ))}
            </div>
            <div className="h-10 w-full rounded-lg bg-muted" />
            <div className="space-y-2.5">
                {Array.from({ length: 5 }).map((_, i) => (
                    <div
                        key={i}
                        className="h-16 rounded-xl border border-border bg-card"
                    />
                ))}
            </div>
        </div>
    );
}