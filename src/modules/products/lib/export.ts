import writeXlsxFile, { type Row, type SheetData } from "write-excel-file/browser";
import { buildCsvContent, downloadCsv } from "@/shared/lib/formatters";

export type ExportFormat = "xlsx" | "csv";

export type ExportProductRow = {
    name: string;
    categoryName: string | null;
    type: string;
    status: string;
    unit: string | null;
    isSimpleProduct: boolean;
    variants: Array<{
        label: string;
        sku: string | null;
        isActive: boolean;
        sellingPriceKobo: number;
        costPriceKobo: number | null;
        trackStock: boolean;
        stockQuantity: number;
        reservedQuantity: number;
        availableQuantity: number;
        lowStockThreshold: number | null;
        marginPercent: number | null;
        stockValueKobo: number | null;
    }>;
};

export type ExportTrackedVariantRow = {
    productName: string;
    categoryName: string | null;
    productUnit: string | null;
    variantLabel: string;
    isDefault: boolean;
    sku: string | null;
    sellingPriceKobo: number;
    costPriceKobo: number | null;
    stockQuantity: number;
    reservedQuantity: number;
    availableQuantity: number;
    lowStockThreshold: number | null;
    stockState: "OUT" | "LOW" | "OK";
    marginPercent: number | null;
    stockValueKobo: number | null;
};

export type ExportMovementRow = {
    createdAt: Date | string;
    productName: string;
    variantLabel: string;
    isDefaultVariant: boolean;
    sku: string | null;
    reason: string;
    changeQty: number;
    balanceAfter: number;
    unitCostKobo: number | null;
    note: string | null;
};

const HEADER_STYLE = {
    fontWeight: "bold" as const,
    backgroundColor: "#f4f2ee",
    color: "#18181b",
    bottomBorderStyle: "thin" as const,
    bottomBorderColor: "#d6d3d1",
};

const NAIRA_FORMAT = '"₦"#,##0.00';

function todayStamp(): string {
    return new Date().toISOString().slice(0, 10);
}

function koboToNairaNumber(kobo: number): number;
function koboToNairaNumber(kobo: null): null;
function koboToNairaNumber(kobo: number | null): number | null {
    if (kobo === null) return null;
    return kobo / 100;
}

function koboToCsvAmount(kobo: number | null): string {
    if (kobo === null) return "";
    return (kobo / 100).toFixed(2);
}

/**
 * Exports the filtered Products catalog (flattened to active variants so every SKU/price/stock is clean).
 */
export async function exportProductsCatalog(
    products: ExportProductRow[],
    options: { format: ExportFormat; canViewCosts: boolean; businessName?: string },
) {
    const baseName = `vendordesk-products-${todayStamp()}`;
    const { format, canViewCosts } = options;

    const flatRows = products.flatMap((product) => {
        const active = product.variants.filter((v) => v.isActive);
        const pool = active.length > 0 ? active : product.variants;
        return pool.map((variant) => ({ product, variant }));
    });

    if (format === "csv") {
        const headers = [
            "Product",
            "Option",
            "SKU",
            "Category",
            "Type",
            "Status",
            "Unit",
            "Selling Price (NGN)",
            "Stock On Shelf",
            "Held For Orders",
            "Available",
            ...(canViewCosts
                ? ["Average Cost (NGN)", "Margin (%)", "Stock Value (NGN)"]
                : []),
        ];

        const rows = flatRows.map(({ product, variant }) => [
            product.name,
            product.isSimpleProduct ? "" : variant.label,
            variant.sku ?? "",
            product.categoryName ?? "",
            product.type,
            product.status,
            product.unit ?? "",
            koboToCsvAmount(variant.sellingPriceKobo),
            variant.trackStock ? variant.stockQuantity : "Not tracked",
            variant.trackStock ? variant.reservedQuantity : "",
            variant.trackStock ? variant.availableQuantity : "Not tracked",
            ...(canViewCosts
                ? [
                    koboToCsvAmount(variant.costPriceKobo),
                    variant.marginPercent !== null ? variant.marginPercent.toFixed(1) : "",
                    koboToCsvAmount(variant.stockValueKobo),
                ]
                : []),
        ]);

        downloadCsv(`${baseName}.csv`, buildCsvContent(headers, rows));
        return;
    }

    const headerRow: Row = [
        { value: "Product", ...HEADER_STYLE },
        { value: "Option", ...HEADER_STYLE },
        { value: "SKU", ...HEADER_STYLE },
        { value: "Category", ...HEADER_STYLE },
        { value: "Status", ...HEADER_STYLE },
        { value: "Selling Price", ...HEADER_STYLE, align: "right" },
        { value: "On Shelf", ...HEADER_STYLE, align: "right" },
        { value: "Held", ...HEADER_STYLE, align: "right" },
        { value: "Available", ...HEADER_STYLE, align: "right" },
        ...(canViewCosts
            ? [
                { value: "Avg Cost", ...HEADER_STYLE, align: "right" as const },
                { value: "Margin", ...HEADER_STYLE, align: "right" as const },
                { value: "Stock Value", ...HEADER_STYLE, align: "right" as const },
            ]
            : []),
    ];

    const dataRows: Row[] = flatRows.map(({ product, variant }) => [
        { value: product.name, type: String },
        { value: product.isSimpleProduct ? "" : variant.label, type: String },
        { value: variant.sku ?? "", type: String },
        { value: product.categoryName ?? "", type: String },
        { value: product.status, type: String },
        {
            value: koboToNairaNumber(variant.sellingPriceKobo),
            type: Number,
            format: NAIRA_FORMAT,
        },
        variant.trackStock
            ? { value: variant.stockQuantity, type: Number }
            : { value: "Not tracked", type: String },
        variant.trackStock
            ? { value: variant.reservedQuantity, type: Number }
            : { value: "", type: String },
        variant.trackStock
            ? { value: variant.availableQuantity, type: Number }
            : { value: "Not tracked", type: String },
        ...(canViewCosts
            ? [
                variant.costPriceKobo !== null
                    ? {
                        value: koboToNairaNumber(variant.costPriceKobo),
                        type: Number,
                        format: NAIRA_FORMAT,
                    }
                    : { value: "Not set", type: String },
                variant.marginPercent !== null
                    ? {
                        value: variant.marginPercent / 100,
                        type: Number,
                        format: "0.0%",
                    }
                    : { value: "", type: String },
                variant.stockValueKobo !== null
                    ? {
                        value: koboToNairaNumber(variant.stockValueKobo),
                        type: Number,
                        format: NAIRA_FORMAT,
                    }
                    : { value: "", type: String },
            ]
            : []),
    ]);

    const sheetData: SheetData = [headerRow, ...dataRows];
    const columns = [
        { width: 28 },
        { width: 16 },
        { width: 14 },
        { width: 16 },
        { width: 12 },
        { width: 16 },
        { width: 11 },
        { width: 10 },
        { width: 11 },
        ...(canViewCosts ? [{ width: 16 }, { width: 11 }, { width: 18 }] : []),
    ];

    await (await writeXlsxFile(sheetData, {
        columns,
        sheet: "Products",
        stickyRowsCount: 1,
    })).toFile(`${baseName}.xlsx`);
}

/**
 * Exports Tracked Inventory / Stock Valuation (with a bold Grand Total row for privileged roles).
 */
export async function exportTrackedInventory(
    items: ExportTrackedVariantRow[],
    options: { format: ExportFormat; canViewCosts: boolean },
) {
    const baseName = `vendordesk-inventory-${todayStamp()}`;
    const { format, canViewCosts } = options;

    if (format === "csv") {
        const headers = [
            "Product",
            "Option",
            "SKU",
            "Category",
            "Status",
            "On Shelf",
            "Held",
            "Available",
            "Alert At",
            "Selling Price (NGN)",
            ...(canViewCosts
                ? ["Average Cost (NGN)", "Stock Value (NGN)"]
                : []),
        ];

        const rows = items.map((item) => [
            item.productName,
            item.isDefault ? "" : item.variantLabel,
            item.sku ?? "",
            item.categoryName ?? "",
            item.stockState,
            item.stockQuantity,
            item.reservedQuantity,
            item.availableQuantity,
            item.lowStockThreshold ?? "",
            koboToCsvAmount(item.sellingPriceKobo),
            ...(canViewCosts
                ? [
                    koboToCsvAmount(item.costPriceKobo),
                    koboToCsvAmount(item.stockValueKobo),
                ]
                : []),
        ]);

        downloadCsv(`${baseName}.csv`, buildCsvContent(headers, rows));
        return;
    }

    const headerRow: Row = [
        { value: "Product", ...HEADER_STYLE },
        { value: "Option", ...HEADER_STYLE },
        { value: "SKU", ...HEADER_STYLE },
        { value: "Category", ...HEADER_STYLE },
        { value: "State", ...HEADER_STYLE },
        { value: "On Shelf", ...HEADER_STYLE, align: "right" },
        { value: "Held", ...HEADER_STYLE, align: "right" },
        { value: "Available", ...HEADER_STYLE, align: "right" },
        { value: "Alert At", ...HEADER_STYLE, align: "right" },
        { value: "Selling Price", ...HEADER_STYLE, align: "right" },
        ...(canViewCosts
            ? [
                { value: "Avg Cost", ...HEADER_STYLE, align: "right" as const },
                { value: "Stock Value", ...HEADER_STYLE, align: "right" as const },
            ]
            : []),
    ];

    const dataRows: Row[] = items.map((item) => [
        { value: item.productName, type: String },
        { value: item.isDefault ? "" : item.variantLabel, type: String },
        { value: item.sku ?? "", type: String },
        { value: item.categoryName ?? "", type: String },
        { value: item.stockState, type: String },
        { value: item.stockQuantity, type: Number },
        { value: item.reservedQuantity, type: Number },
        { value: item.availableQuantity, type: Number },
        item.lowStockThreshold !== null
            ? { value: item.lowStockThreshold, type: Number }
            : { value: "", type: String },
        {
            value: koboToNairaNumber(item.sellingPriceKobo),
            type: Number,
            format: NAIRA_FORMAT,
        },
        ...(canViewCosts
            ? [
                item.costPriceKobo !== null
                    ? {
                        value: koboToNairaNumber(item.costPriceKobo),
                        type: Number,
                        format: NAIRA_FORMAT,
                    }
                    : { value: "Not set", type: String },
                item.stockValueKobo !== null
                    ? {
                        value: koboToNairaNumber(item.stockValueKobo),
                        type: Number,
                        format: NAIRA_FORMAT,
                    }
                    : { value: "", type: String },
            ]
            : []),
    ]);

    const sheetData: SheetData = [headerRow, ...dataRows];

    if (canViewCosts && items.length > 0) {
        const totalUnits = items.reduce((s, i) => s + i.stockQuantity, 0);
        const totalValueKobo = items.reduce(
            (s, i) => s + (i.stockValueKobo ?? 0),
            0,
        );
        sheetData.push([
            { value: "TOTAL", fontWeight: "bold", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: totalUnits, type: Number, fontWeight: "bold", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            { value: "", topBorderStyle: "thin" },
            {
                value: koboToNairaNumber(totalValueKobo),
                type: Number,
                format: NAIRA_FORMAT,
                fontWeight: "bold",
                topBorderStyle: "thin",
            },
        ]);
    }

    const columns = [
        { width: 28 },
        { width: 16 },
        { width: 14 },
        { width: 16 },
        { width: 10 },
        { width: 11 },
        { width: 9 },
        { width: 11 },
        { width: 10 },
        { width: 16 },
        ...(canViewCosts ? [{ width: 16 }, { width: 18 }] : []),
    ];

    await (await writeXlsxFile(sheetData, {
        columns,
        sheet: "Inventory",
        stickyRowsCount: 1,
    })).toFile(`${baseName}.xlsx`);
}

/**
 * Exports the global Stock History audit log.
 */
export async function exportInventoryMovements(
    movements: ExportMovementRow[],
    options: { format: ExportFormat; canViewCosts: boolean },
) {
    const baseName = `vendordesk-stock-history-${todayStamp()}`;
    const { format, canViewCosts } = options;

    if (format === "csv") {
        const headers = [
            "Date",
            "Product",
            "Option",
            "SKU",
            "Reason",
            "Change",
            "Balance After",
            ...(canViewCosts ? ["Unit Cost (NGN)"] : []),
            "Note",
        ];

        const rows = movements.map((m) => [
            new Date(m.createdAt).toLocaleString("en-NG"),
            m.productName,
            m.isDefaultVariant ? "" : m.variantLabel,
            m.sku ?? "",
            m.reason,
            m.changeQty,
            m.balanceAfter,
            ...(canViewCosts ? [koboToCsvAmount(m.unitCostKobo)] : []),
            m.note ?? "",
        ]);

        downloadCsv(`${baseName}.csv`, buildCsvContent(headers, rows));
        return;
    }

    const headerRow: Row = [
        { value: "Date", ...HEADER_STYLE },
        { value: "Product", ...HEADER_STYLE },
        { value: "Option", ...HEADER_STYLE },
        { value: "SKU", ...HEADER_STYLE },
        { value: "Reason", ...HEADER_STYLE },
        { value: "Change", ...HEADER_STYLE, align: "right" },
        { value: "Balance After", ...HEADER_STYLE, align: "right" },
        ...(canViewCosts
            ? [{ value: "Unit Cost", ...HEADER_STYLE, align: "right" as const }]
            : []),
        { value: "Note", ...HEADER_STYLE },
    ];

    const dataRows: Row[] = movements.map((m) => [
        { value: new Date(m.createdAt).toLocaleString("en-NG"), type: String },
        { value: m.productName, type: String },
        { value: m.isDefaultVariant ? "" : m.variantLabel, type: String },
        { value: m.sku ?? "", type: String },
        { value: m.reason, type: String },
        { value: m.changeQty, type: Number },
        { value: m.balanceAfter, type: Number },
        ...(canViewCosts
            ? [
                m.unitCostKobo !== null
                    ? {
                        value: koboToNairaNumber(m.unitCostKobo),
                        type: Number,
                        format: NAIRA_FORMAT,
                    }
                    : { value: "", type: String },
            ]
            : []),
        { value: m.note ?? "", type: String },
    ]);

    await (await writeXlsxFile([headerRow, ...dataRows], {
        columns: [
            { width: 20 },
            { width: 26 },
            { width: 15 },
            { width: 14 },
            { width: 18 },
            { width: 10 },
            { width: 13 },
            ...(canViewCosts ? [{ width: 15 }] : []),
            { width: 32 },
        ],
        sheet: "Stock History",
        stickyRowsCount: 1,
    })).toFile(`${baseName}.xlsx`);
}