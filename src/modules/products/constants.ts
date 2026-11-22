import {
    inventoryMovementReasonEnum,
    productStatusEnum,
    productTypeEnum,
    vendorMemberRoleEnum,
} from "@/db/schema/enums";

export type ProductType = (typeof productTypeEnum.enumValues)[number];
export type ProductStatus = (typeof productStatusEnum.enumValues)[number];
export type InventoryMovementReason =
    (typeof inventoryMovementReasonEnum.enumValues)[number];
export type VendorMemberRole = (typeof vendorMemberRoleEnum.enumValues)[number];

/**
 * System-reserved fallback label for a product's single hidden default variant.
 * The UI hides this label whenever a product has only one default variant.
 */
export const SYSTEM_DEFAULT_VARIANT_LABEL = "Standard" as const;

/**
 * Roles permitted to view supplier cost prices, average cost (WAC),
 * inventory valuation, and profit margins.
 */
export const COST_PRIVILEGED_ROLES: ReadonlySet<VendorMemberRole> = new Set([
    "OWNER",
    "ACCOUNTANT",
]);

export function canViewCostPrices(role: VendorMemberRole): boolean {
    return COST_PRIVILEGED_ROLES.has(role);
}

export const PRODUCT_TYPE_META: Record<
    ProductType,
    {
        label: string;
        helperText: string;
        supportsStock: boolean;
        requiresDelivery: boolean;
    }
> = {
    PRODUCT: {
        label: "Physical product",
        helperText: "Tangible item you stock or deliver to customers.",
        supportsStock: true,
        requiresDelivery: true,
    },
    SERVICE: {
        label: "Service",
        helperText: "Bookings, sessions, or labor with no physical shelf stock.",
        supportsStock: false,
        requiresDelivery: false,
    },
    DIGITAL: {
        label: "Digital item",
        helperText: "Files, guides, or downloads with no stock or delivery needed.",
        supportsStock: false,
        requiresDelivery: false,
    },
};

export const PRODUCT_STATUS_META: Record<
    ProductStatus,
    {
        label: string;
        visibleOnStorefront: boolean;
        allowNewOrders: boolean;
    }
> = {
    DRAFT: {
        label: "Draft",
        visibleOnStorefront: false,
        allowNewOrders: false,
    },
    ACTIVE: {
        label: "Active",
        visibleOnStorefront: true,
        allowNewOrders: true,
    },
    ARCHIVED: {
        label: "Archived",
        visibleOnStorefront: false,
        allowNewOrders: false,
    },
};

export const MOVEMENT_REASON_META: Record<
    InventoryMovementReason,
    {
        label: string;
        helperText: string;
        direction: "IN" | "OUT" | "EITHER";
        affectsWac: boolean;
        impactsProfitAsWriteOff: boolean;
        userSelectableInAdjustment: boolean;
    }
> = {
    OPENING_STOCK: {
        label: "Opening stock",
        helperText: "Stock already on hand before tracking started.",
        direction: "IN",
        affectsWac: true,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    RESTOCK: {
        label: "Restock",
        helperText: "New stock purchased from a supplier.",
        direction: "IN",
        affectsWac: true,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    PRODUCTION_BATCH: {
        label: "Production batch",
        helperText: "Newly produced batch added to sellable stock.",
        direction: "IN",
        affectsWac: true,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    SALE: {
        label: "Sale",
        helperText: "Deducted by a customer order.",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    ORDER_CANCELLED: {
        label: "Order cancelled",
        helperText: "Returned to stock after an order cancellation.",
        direction: "IN",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    RETURN: {
        label: "Customer return",
        helperText: "Sellable item returned by a customer.",
        direction: "IN",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: true,
    },
    MANUAL_ADJUSTMENT: {
        label: "Count correction",
        helperText: "Fix a mismatch between your shelf count and the app.",
        direction: "EITHER",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: true,
    },
    DAMAGE: {
        label: "Damaged / expired",
        helperText: "Broken, spoiled, or unsellable stock (counts as a loss).",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: true,
        userSelectableInAdjustment: true,
    },
    PROMO_GIFT: {
        label: "Promo / influencer gift",
        helperText: "Free units given for marketing or PR (counts as promo cost).",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: true,
        userSelectableInAdjustment: true,
    },
    THEFT_LOSS: {
        label: "Missing / lost stock",
        helperText: "Unaccounted missing stock (counts as a loss).",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: true,
        userSelectableInAdjustment: true,
    },
    RESTOCK_REVERSAL: {
        label: "Restock reversed",
        helperText: "Compensating entry reversing a mistaken restock.",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
};

/**
 * Optional quick-pick suggestions for the UI unit field.
 * Never enforced by DB or Zod—vendors can leave unit blank or type any custom unit.
 */
export const SUGGESTED_PRODUCT_UNITS = [
    "piece",
    "pack",
    "box",
    "bottle",
    "set",
    "dozen",
    "kg",
    "bowl",
    "yard",
] as const;