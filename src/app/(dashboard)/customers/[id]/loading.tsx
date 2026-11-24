export default function CustomerDetailLoading() {
    return (
        <div className="space-y-5 animate-pulse">
            <div className="space-y-2">
                <div className="h-4 w-32 rounded bg-muted" />
                <div className="h-7 w-48 rounded-lg bg-muted" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                    <div
                        key={i}
                        className="h-24 rounded-xl border border-border bg-card"
                    />
                ))}
            </div>
            <div className="h-64 rounded-xl border border-border bg-card" />
        </div>
    );
}