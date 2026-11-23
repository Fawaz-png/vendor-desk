"use client";

import { formatNairaCompact } from "@/shared/lib/formatters";
import type { listProducts } from "../queries";

export type ProductCatalogRow = Awaited<ReturnType<typeof listProducts>>[number];

type ProductsPrintSheetProps = {
    businessName: string;
    products: ProductCatalogRow[];
};

export function ProductsPrintSheet({
    businessName,
    products,
}: ProductsPrintSheetProps) {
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
                        Item price list
                    </p>
                </div>
                <p className="text-xs text-muted-foreground">
                    Updated {today} · {products.length} item
                    {products.length === 1 ? "" : "s"}
                </p>
            </div>

            <table className="w-full border-collapse text-left text-xs">
                <thead>
                    <tr className="border-b border-border bg-secondary/60">
                        <th className="py-2 pr-3 font-semibold">Item</th>
                        <th className="py-2 pr-3 font-semibold">Category</th>
                        <th className="py-2 pr-3 text-right font-semibold">
                            Price
                        </th>
                        <th className="py-2 text-right font-semibold">
                            Availability
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-border">
                    {products.map((product) => {
                        const activeVariants = product.variants.filter(
                            (v) => v.isActive,
                        );
                        const pool =
                            activeVariants.length > 0
                                ? activeVariants
                                : product.variants;

                        return pool.map((variant, idx) => (
                            <tr
                                key={variant.id}
                                className="print-break-avoid align-top"
                            >
                                <td className="py-2 pr-3">
                                    <p className="font-medium">
                                        {product.name}
                                        {!product.isSimpleProduct && (
                                            <span className="font-normal text-muted-foreground">
                                                {" "}
                                                — {variant.label}
                                            </span>
                                        )}
                                    </p>
                                    {variant.priceTiers.length > 0 && (
                                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                                            Buy more and pay less:{" "}
                                            {variant.priceTiers
                                                .map(
                                                    (t) =>
                                                        `${t.minQty}+ @ ${formatNairaCompact(t.unitPriceKobo)}`,
                                                )
                                                .join(" · ")}
                                        </p>
                                    )}
                                </td>
                                <td className="py-2 pr-3 text-muted-foreground">
                                    {idx === 0 ? (product.categoryName ?? "—") : ""}
                                </td>
                                <td className="money py-2 pr-3 text-right font-semibold">
                                    {formatNairaCompact(variant.sellingPriceKobo)}
                                </td>
                                <td className="py-2 text-right text-muted-foreground">
                                    {!variant.trackStock
                                        ? "Available"
                                        : variant.availableQuantity > 0
                                            ? "In stock"
                                            : "Sold out"}
                                </td>
                            </tr>
                        ));
                    })}
                </tbody>
            </table>
        </div>
    );
}