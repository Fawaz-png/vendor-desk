export default function DashboardLoading() {
    return (
        <div className="animate-pulse space-y-8">
            <div className="flex items-end justify-between">
                <div className="space-y-2">
                    <div className="h-4 w-32 rounded bg-secondary" />
                    <div className="h-8 w-52 rounded bg-secondary" />
                </div>
                <div className="h-10 w-28 rounded-lg bg-secondary" />
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
                <div className="h-72 rounded-2xl border border-border bg-card p-6 lg:col-span-7" />
                <div className="space-y-6 lg:col-span-5">
                    <div className="h-32 rounded-2xl border border-border bg-card p-5" />
                    <div className="h-48 rounded-2xl border border-border bg-card p-5" />
                </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
                <div className="h-56 rounded-2xl border border-border bg-card p-6 lg:col-span-8" />
                <div className="h-56 rounded-2xl border border-border bg-card p-6 lg:col-span-4" />
            </div>
        </div>
    );
}