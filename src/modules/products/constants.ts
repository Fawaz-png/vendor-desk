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
        label: "Physical item",
        helperText: "Something you keep in stock or send to a customer.",
        supportsStock: true,
        requiresDelivery: true,
    },
    SERVICE: {
        label: "Service",
        helperText: "Work you do for a customer, like styling or lessons.",
        supportsStock: false,
        requiresDelivery: false,
    },
    DIGITAL: {
        label: "Digital item",
        helperText: "A file or download customers get online.",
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
        label: "For sale",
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
        label: "Stock you already had",
        helperText: "Items you had before you started counting stock here.",
        direction: "IN",
        affectsWac: true,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    RESTOCK: {
        label: "Stock purchase",
        helperText: "New items bought to sell.",
        direction: "IN",
        affectsWac: true,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    PRODUCTION_BATCH: {
        label: "Made or prepared",
        helperText: "Items you made or prepared and added to your stock.",
        direction: "IN",
        affectsWac: true,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    SALE: {
        label: "Sale",
        helperText: "Items removed from stock for a customer order.",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    ORDER_CANCELLED: {
        label: "Order cancelled",
        helperText: "Items put back after an order was cancelled.",
        direction: "IN",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: false,
    },
    RETURN: {
        label: "Returned by customer",
        helperText: "Sellable item returned by a customer.",
        direction: "IN",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: true,
    },
    MANUAL_ADJUSTMENT: {
        label: "Fix stock count",
        helperText: "Correct a difference between the count in the app and what you have.",
        direction: "EITHER",
        affectsWac: false,
        impactsProfitAsWriteOff: false,
        userSelectableInAdjustment: true,
    },
    DAMAGE: {
        label: "Damaged or expired",
        helperText: "Items that broke, spoiled, or can no longer be sold. This is recorded as a loss.",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: true,
        userSelectableInAdjustment: true,
    },
    PROMO_GIFT: {
        label: "Given away for promo",
        helperText: "Free items sent out to promote your business. This is recorded as a cost.",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: true,
        userSelectableInAdjustment: true,
    },
    THEFT_LOSS: {
        label: "Missing or lost",
        helperText: "Items you can no longer find. This is recorded as a loss.",
        direction: "OUT",
        affectsWac: false,
        impactsProfitAsWriteOff: true,
        userSelectableInAdjustment: true,
    },
    RESTOCK_REVERSAL: {
        label: "Stock purchase undone",
        helperText: "A correction for a stock purchase recorded by mistake.",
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