export default function ProductDetailLoading() {
    return (
        <div className="animate-pulse space-y-6">
            <div className="h-4 w-28 rounded bg-secondary" />
            <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                    <div className="h-16 w-16 rounded-2xl bg-secondary" />
                    <div className="space-y-2">
                        <div className="h-6 w-48 rounded-lg bg-secondary" />
                        <div className="h-3.5 w-32 rounded bg-secondary" />
                    </div>
                </div>
                <div className="flex gap-2">
                    <div className="h-9 w-24 rounded-lg bg-secondary" />
                    <div className="h-9 w-24 rounded-lg bg-secondary" />
                </div>
            </div>
            <div className="h-56 rounded-2xl border border-border bg-card" />
            <div className="h-64 rounded-2xl border border-border bg-card" />
        </div>
    );
}
