import { formatNairaCompact } from "@/shared/lib/formatters";
import type { listTrackedVariants } from "../queries";

export type TrackedVariantRow = Awaited<
    ReturnType<typeof listTrackedVariants>
>[number];

type InventoryPrintSheetProps = {
    businessName: string;
    items: TrackedVariantRow[];
};

export function InventoryPrintSheet({
    businessName,
    items,
}: InventoryPrintSheetProps) {
    const today = new Date().toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
        year: "numeric",
    });

    return (
        <div className="print-only space-y-5 text-foreground">
            <div className="flex items-end justify-between border-b-2 border-foreground pb-3">
                <div>
                    <h1 className="text-xl font-bold tracking-tight">
                        {businessName}
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Shelf Count Clipboard
                    </p>
                </div>
                <p className="text-xs text-muted-foreground">
                    {today} · {items.length} item{items.length === 1 ? "" : "s"}
                </p>
            </div>

            <table className="w-full border-collapse text-left text-xs">
                <thead>
                    <tr className="border-b border-border bg-secondary/60">
                        <th className="py-2 pr-3 font-semibold">Item</th>
                        <th className="py-2 pr-3 font-semibold">Item code</th>
                        <th className="py-2 pr-3 text-right font-semibold">
                            App count
                        </th>
                        <th className="py-2 pr-3 text-right font-semibold">
                            Shelf count
                        </th>
                        <th className="py-2 text-right font-semibold">
                            Difference
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {items.map((item) => (
                        <tr
                            key={item.variantId}
                            className="print-break-avoid align-top"
                        >
                            <td className="py-2 pr-3">
                                <p className="font-medium">
                                    {item.productName}
                                    {!item.isDefault && (
                                        <span className="font-normal text-muted-foreground">
                                            {" "}
                                            — {item.variantLabel}
                                        </span>
                                    )}
                                </p>
                            </td>
                            <td className="py-2 pr-3 text-muted-foreground">
                                {item.sku ?? "—"}
                            </td>
                            <td className="money py-2 pr-3 text-right">
                                {item.stockQuantity}
                            </td>
                            <td className="py-2 pr-3 text-right">________</td>
                            <td className="py-2 text-right">________</td>
                        </tr>
                    ))}
                </tbody>
                {items.some((item) => item.stockValueKobo !== null) && (
                    <tfoot>
                        <tr className="border-t border-border">
                            <td
                                colSpan={2}
                                className="py-2 pr-3 font-semibold"
                            >
                                What you paid for stock
                            </td>
                            <td
                                colSpan={3}
                                className="money py-2 text-right font-semibold"
                            >
                                {formatNairaCompact(
                                    items.reduce(
                                        (total, item) =>
                                            total +
                                            (item.stockValueKobo ?? 0),
                                        0,
                                    ),
                                )}
                            </td>
                        </tr>
                    </tfoot>
                )}
            </table>
        </div>
    );
}
