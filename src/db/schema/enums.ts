import { pgEnum } from 'drizzle-orm/pg-core';

// Domain 1: Identity & Workspace
export const vendorMemberRoleEnum = pgEnum('vendor_member_role', [
    'OWNER',
    'STAFF',
    'ACCOUNTANT',
]);

export const financialAccountTypeEnum = pgEnum('financial_account_type', [
    'BANK',
    'MOBILE_MONEY',
    'CASH',
    'OTHER',
]);

// Domain 2: Catalog & Inventory
export const productTypeEnum = pgEnum("product_type", [
    "PRODUCT",
    "SERVICE",
    "DIGITAL",
]);

export const productStatusEnum = pgEnum("product_status", [
    "DRAFT",
    "ACTIVE",
    "ARCHIVED",
]);

export const inventoryMovementReasonEnum = pgEnum("inventory_movement_reason", [
    "SALE",
    "RESTOCK",
    "OPENING_STOCK",
    "PRODUCTION_BATCH",
    "ORDER_CANCELLED",
    "RETURN",
    "MANUAL_ADJUSTMENT",
    "DAMAGE",
    "PROMO_GIFT",
    "THEFT_LOSS",
    "RESTOCK_REVERSAL",
]);

// Domain 3: Sales & Fulfillment
export const orderStockStateEnum = pgEnum('order_stock_state', [
    'NONE',
    'RESERVED',
    'DEDUCTED',
]);

export const discountTypeEnum = pgEnum('discount_type', [
    'PERCENTAGE',
    'FIXED_AMOUNT',
]);

export const captureMethodEnum = pgEnum('capture_method', [
    'STOREFRONT',
    'MANUAL',
    'AI_PASTE',
]);

export const fulfillmentModeEnum = pgEnum('fulfillment_mode', [
    'FIXED_ZONE',
    'PAY_RIDER_DIRECTLY',
    'DYNAMIC_QUOTE',
    'PICKUP',
    'DIGITAL_OR_SERVICE',
]);

export const paymentStatusEnum = pgEnum('payment_status', [
    'UNPAID',
    'PART_PAID',
    'PAID',
    'PART_REFUNDED',
    'REFUNDED',
]);

export const fulfillmentStatusEnum = pgEnum('fulfillment_status', [
    'UNFULFILLED',
    'DISPATCHED',
    'COMPLETED',
    'CANCELLED',
]);

// Domain 4: Bookkeeping, Monitoring & Audit
export const accountingGroupEnum = pgEnum('accounting_group', [
    'COGS_PRODUCTION',
    'OPEX',
    'ASSET',
]);

export const billTypeEnum = pgEnum('bill_type', [
    'OPERATING_EXPENSE',
    'PRODUCTION_COST',
    'INVENTORY_RESTOCK',
]);

export const billStatusEnum = pgEnum('bill_status', [
    'UNPAID',
    'PART_PAID',
    'PAID',
    'OVERDUE',
    'CANCELLED',
]);

export const ledgerDirectionEnum = pgEnum('ledger_direction', ['IN', 'OUT']);

export const ledgerEntryTypeEnum = pgEnum('ledger_entry_type', [
    'ORDER_PAYMENT',
    'ORDER_REFUND',
    'OPERATING_EXPENSE',
    'PRODUCTION_COST',
    'INVENTORY_RESTOCK',
    'RIDER_PAYOUT',
    'BILL_PAYMENT',
    'BANK_FEE',
    'OWNER_DRAWING',
    'OWNER_CAPITAL',
    'ACCOUNT_TRANSFER',
    'BALANCE_ADJUSTMENT',
]);

export const paymentMethodEnum = pgEnum('payment_method', [
    'BANK_TRANSFER',
    'CASH',
    'POS',
    'PAYSTACK',
    'OTHER',
]);

export const budgetTargetTypeEnum = pgEnum('budget_target_type', [
    'SPEND_CAP',
    'REVENUE_TARGET',
    'PROFIT_TARGET',
]);

export const budgetPeriodTypeEnum = pgEnum('budget_period_type', [
    'WEEKLY',
    'MONTHLY',
    'QUARTERLY',
]);

export const taggableEntityTypeEnum = pgEnum('taggable_entity_type', [
    'ORDER',
    'LEDGER_ENTRY',
    'BILL',
    'PRODUCT',
]);

export const auditEntityTypeEnum = pgEnum('audit_entity_type', [
    'ORDER',
    'CUSTOMER',
    'PRODUCT',
    'VARIANT',
    'LEDGER_ENTRY',
    'BILL',
    'ACCOUNT',
    'DISCOUNT',
    'SETTINGS',
]);