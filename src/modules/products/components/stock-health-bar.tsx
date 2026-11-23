"use client";

type StockHealthBarProps = {
    availableQuantity: number;
    reservedQuantity?: number;
    lowStockThreshold?: number | null;
    unit?: string | null;
    trackStock: boolean;
    compact?: boolean;
};

export function StockHealthBar({
    availableQuantity,
    reservedQuantity = 0,
    lowStockThreshold = null,
    unit = null,
    trackStock,
    compact = false,
}: StockHealthBarProps) {
    if (!trackStock) {
        return (
            <span className="inline-flex items-center rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
                Not tracked
            </span>
        );
    }

    const isOut = availableQuantity <= 0;
    const isLow =
        !isOut &&
        lowStockThreshold !== null &&
        availableQuantity <= lowStockThreshold;

    // Visual fill benchmark: 3x low-stock threshold (or 15 units if no threshold set)
    const visualCap =
        lowStockThreshold && lowStockThreshold > 0
            ? Math.max(lowStockThreshold * 3, 6)
            : 15;
    const fillPercent = isOut
        ? 0
        : Math.min(100, Math.max(8, Math.round((availableQuantity / visualCap) * 100)));

    const barColor = isOut
        ? "bg-destructive"
        : isLow
            ? "bg-warning"
            : "bg-success";

    const pillStyle = isOut
        ? "bg-destructive/10 text-destructive"
        : isLow
            ? "bg-warning/15 text-warning"
            : "bg-success/10 text-success";

    const statusLabel = isOut ? "Out" : isLow ? "Low" : "In stock";
    const unitText = unit ? ` ${unit}` : "";

    return (
        <div className={compact ? "min-w-[96px]" : "min-w-[128px]"}>
            <div className="flex items-center justify-between gap-2">
                <span className="money text-sm font-semibold text-foreground">
                    {availableQuantity}
                    {unitText && (
                        <span className="font-normal text-muted-foreground">
                            {unitText}
                        </span>
                    )}
                </span>
                <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${pillStyle}`}
                >
                    {statusLabel}
                </span>
            </div>

            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${fillPercent}%` }}
                />
            </div>

            {reservedQuantity > 0 && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                    {reservedQuantity} set aside for customer orders
                </p>
            )}
        </div>
    );
}