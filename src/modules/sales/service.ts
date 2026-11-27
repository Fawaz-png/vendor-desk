import { and, eq, ne, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
    financialAccounts,
    salesChannels,
    vendors,
} from "@/db/schema/identity";
import {
    inventoryMovements,
    productPriceTiers,
    products,
    productVariants,
} from "@/db/schema/catalog";
import {
    customers,
    discounts,
    orderItems,
    orders,
} from "@/db/schema/sales";
import { auditLogs, ledgerEntries } from "@/db/schema/finance";
import {
    calculateLineTotalKobo,
    calculateOrderTotals,
    canTransitionFulfillment,
    derivePaymentStatus,
    formatOrderCode,
    normalizeCustomerPhone,
    normalizeInstagramHandle,
    resolveTieredUnitPriceKobo,
    type OrderStockState,
} from "./constants";
import type {
    AssignDispatchAndQuoteInput,
    BatchUpdateFulfillmentStatusInput,
    CancelOrderInput,
    CreateOrderInput,
    EditUnfulfilledOrderInput,
    RecordOrderPaymentInput,
    RefundOrderPaymentInput,
    UpdateFulfillmentStatusInput,
    UpsertCustomerInput,
    UpdateCustomerInput
} from "./validators";

export interface SalesServiceContext {
    vendorId: string;
    userId: string;
}

export class SalesServiceError extends Error {
    constructor(
        public readonly code:
            | "NOT_FOUND"
            | "CONFLICT"
            | "INSUFFICIENT_STOCK"
            | "INVALID_STATE"
            | "VALIDATION",
        message: string,
    ) {
        super(message);
        this.name = "SalesServiceError";
    }
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function verifyActiveAccounts(
    tx: DbTx,
    vendorId: string,
    accountIds: string[],
): Promise<void> {
    const uniqueIds = [...new Set(accountIds)];
    if (uniqueIds.length === 0) return;

    const found = await tx
        .select({ id: financialAccounts.id })
        .from(financialAccounts)
        .where(
            and(
                eq(financialAccounts.vendorId, vendorId),
                eq(financialAccounts.isActive, true),
                inArray(financialAccounts.id, uniqueIds),
            ),
        );

    if (found.length !== uniqueIds.length) {
        throw new SalesServiceError(
            "NOT_FOUND",
            "One or more selected payment accounts are invalid or inactive.",
        );
    }
}

async function resolveCustomerInTx(
    tx: DbTx,
    ctx: SalesServiceContext,
    input: {
        customerId?: string | null;
        customer?: UpsertCustomerInput | null;
        deliveryAddress?: string | null;
    },
): Promise<{ id: string; name: string }> {
    if (input.customerId) {
        const [existing] = await tx
            .select({
                id: customers.id,
                name: customers.name,
                defaultAddress: customers.defaultAddress,
            })
            .from(customers)
            .where(
                and(
                    eq(customers.vendorId, ctx.vendorId),
                    eq(customers.id, input.customerId),
                    isNull(customers.deletedAt),
                ),
            );

        if (!existing) {
            throw new SalesServiceError("NOT_FOUND", "Selected customer was not found.");
        }

        // Progressive capture: remember first delivery address automatically
        if (input.deliveryAddress && !existing.defaultAddress) {
            await tx
                .update(customers)
                .set({ defaultAddress: input.deliveryAddress })
                .where(
                    and(
                        eq(customers.vendorId, ctx.vendorId),
                        eq(customers.id, existing.id),
                    ),
                );
        }

        return { id: existing.id, name: existing.name };
    }

    if (!input.customer) {
        throw new SalesServiceError(
            "VALIDATION",
            "Select an existing customer or enter a customer name.",
        );
    }

    const phone = normalizeCustomerPhone(input.customer.phone);
    const instagramHandle = normalizeInstagramHandle(
        input.customer.instagramHandle,
    );
    const defaultAddress =
        input.customer.defaultAddress ?? input.deliveryAddress ?? null;

    // Reuse active customer if phone or IG handle already exists for this vendor
    const matchConditions = [];
    if (phone) matchConditions.push(eq(customers.phone, phone));
    if (instagramHandle) {
        matchConditions.push(eq(customers.instagramHandle, instagramHandle));
    }

    if (matchConditions.length > 0) {
        const [matched] = await tx
            .select({
                id: customers.id,
                name: customers.name,
                phone: customers.phone,
                instagramHandle: customers.instagramHandle,
                defaultAddress: customers.defaultAddress,
            })
            .from(customers)
            .where(
                and(
                    eq(customers.vendorId, ctx.vendorId),
                    isNull(customers.deletedAt),
                    matchConditions.length === 1
                        ? matchConditions[0]
                        : or(...matchConditions),
                ),
            );

        if (matched) {
            const patch: Partial<typeof customers.$inferInsert> = {};
            if (!matched.phone && phone) patch.phone = phone;
            if (!matched.instagramHandle && instagramHandle) {
                patch.instagramHandle = instagramHandle;
            }
            if (!matched.defaultAddress && defaultAddress) {
                patch.defaultAddress = defaultAddress;
            }

            if (Object.keys(patch).length > 0) {
                await tx
                    .update(customers)
                    .set(patch)
                    .where(
                        and(
                            eq(customers.vendorId, ctx.vendorId),
                            eq(customers.id, matched.id),
                        ),
                    );
            }

            return { id: matched.id, name: matched.name };
        }
    }

    const [created] = await tx
        .insert(customers)
        .values({
            vendorId: ctx.vendorId,
            name: input.customer.name,
            phone,
            instagramHandle,
            email: input.customer.email ?? null,
            defaultAddress,
            notes: input.customer.notes ?? null,
        })
        .returning({ id: customers.id, name: customers.name });

    return created;
}

export async function createOrder(
    ctx: SalesServiceContext,
    input: CreateOrderInput,
) {
    return db.transaction(async (tx) => {
        const now = new Date();
        const orderedAt = input.orderedAt ?? now;

        // 1. Validate optional sales channel
        if (input.salesChannelId) {
            const [channel] = await tx
                .select({ id: salesChannels.id })
                .from(salesChannels)
                .where(
                    and(
                        eq(salesChannels.vendorId, ctx.vendorId),
                        eq(salesChannels.id, input.salesChannelId),
                        eq(salesChannels.isActive, true),
                    ),
                );
            if (!channel) {
                throw new SalesServiceError(
                    "NOT_FOUND",
                    "Selected sales channel was not found.",
                );
            }
        }

        // 2. Validate payment accounts upfront
        await verifyActiveAccounts(
            tx,
            ctx.vendorId,
            input.payments.map((p) => p.accountId),
        );

        // 3. Resolve or create customer
        const customer = await resolveCustomerInTx(tx, ctx, {
            customerId: input.customerId,
            customer: input.customer,
            deliveryAddress: input.deliveryAddress,
        });

        // 4. Lock all referenced variants in sorted ID order to prevent deadlocks
        const uniqueVariantIds = [
            ...new Set(
                input.items
                    .map((item) => item.variantId)
                    .filter((id): id is string => Boolean(id)),
            ),
        ].sort();

        const variantMap = new Map<
            string,
            {
                id: string;
                productId: string;
                label: string;
                sellingPriceKobo: number;
                costPriceKobo: number | null;
                trackStock: boolean;
                allowBackorder: boolean;
                stockQuantity: number;
                reservedQuantity: number;
                productName: string;
                productUnit: string | null;
            }
        >();

        const tiersByVariant = new Map<
            string,
            Array<{ minQty: number; unitPriceKobo: number }>
        >();

        if (uniqueVariantIds.length > 0) {
            const lockedVariants = await tx
                .select({
                    id: productVariants.id,
                    productId: productVariants.productId,
                    label: productVariants.label,
                    sellingPriceKobo: productVariants.sellingPriceKobo,
                    costPriceKobo: productVariants.costPriceKobo,
                    trackStock: productVariants.trackStock,
                    allowBackorder: productVariants.allowBackorder,
                    stockQuantity: productVariants.stockQuantity,
                    reservedQuantity: productVariants.reservedQuantity,
                    productName: products.name,
                    productUnit: products.unit,
                })
                .from(productVariants)
                .innerJoin(
                    products,
                    and(
                        eq(products.vendorId, productVariants.vendorId),
                        eq(products.id, productVariants.productId),
                    ),
                )
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        inArray(productVariants.id, uniqueVariantIds),
                    ),
                )
                .orderBy(productVariants.id)
                .for("update");

            if (lockedVariants.length !== uniqueVariantIds.length) {
                throw new SalesServiceError(
                    "NOT_FOUND",
                    "One or more selected products were not found.",
                );
            }

            for (const v of lockedVariants) {
                variantMap.set(v.id, v);
            }

            const tiers = await tx
                .select({
                    variantId: productPriceTiers.variantId,
                    minQty: productPriceTiers.minQty,
                    unitPriceKobo: productPriceTiers.unitPriceKobo,
                })
                .from(productPriceTiers)
                .where(
                    and(
                        eq(productPriceTiers.vendorId, ctx.vendorId),
                        inArray(productPriceTiers.variantId, uniqueVariantIds),
                    ),
                );

            for (const tier of tiers) {
                const list = tiersByVariant.get(tier.variantId) ?? [];
                list.push({ minQty: tier.minQty, unitPriceKobo: tier.unitPriceKobo });
                tiersByVariant.set(tier.variantId, list);
            }
        }

        // 5. Build line snapshots & aggregate tracked quantities per variant
        const trackedQtyByVariant = new Map<string, number>();
        const preparedItems = input.items.map((item) => {
            if (item.variantId) {
                const variant = variantMap.get(item.variantId)!;
                const unitPriceKobo =
                    item.unitPriceKobo ??
                    resolveTieredUnitPriceKobo(
                        variant.sellingPriceKobo,
                        item.quantity,
                        tiersByVariant.get(variant.id) ?? [],
                    );
                const lineTotalKobo = calculateLineTotalKobo(
                    item.quantity,
                    unitPriceKobo,
                    item.discountKobo,
                );

                if (lineTotalKobo < 0) {
                    throw new SalesServiceError(
                        "VALIDATION",
                        `Discount on "${variant.productName}" exceeds line subtotal.`,
                    );
                }

                if (variant.trackStock) {
                    trackedQtyByVariant.set(
                        variant.id,
                        (trackedQtyByVariant.get(variant.id) ?? 0) + item.quantity,
                    );
                }

                return {
                    variantId: variant.id,
                    itemNameSnapshot: variant.productName,
                    variantLabelSnapshot: variant.label,
                    unitLabelSnapshot: variant.productUnit,
                    quantity: item.quantity,
                    unitPriceKobo,
                    unitCostKobo: variant.costPriceKobo, // preserves null when cost isn't set
                    discountKobo: item.discountKobo,
                    lineTotalKobo,
                };
            }

            const unitPriceKobo = item.unitPriceKobo ?? 0;
            const lineTotalKobo = calculateLineTotalKobo(
                item.quantity,
                unitPriceKobo,
                item.discountKobo,
            );
            if (lineTotalKobo < 0) {
                throw new SalesServiceError(
                    "VALIDATION",
                    `Discount on "${item.customName}" exceeds line subtotal.`,
                );
            }

            return {
                variantId: null,
                itemNameSnapshot: item.customName!,
                variantLabelSnapshot: null,
                unitLabelSnapshot: item.customUnitLabel ?? null,
                quantity: item.quantity,
                unitPriceKobo,
                unitCostKobo: item.unitCostKobo ?? null,
                discountKobo: item.discountKobo,
                lineTotalKobo,
            };
        });

        // 6. Verify available stock for all tracked variants before mutating anything
        for (const [variantId, requestedQty] of trackedQtyByVariant) {
            const variant = variantMap.get(variantId)!;
            const available = variant.stockQuantity - variant.reservedQuantity;
            if (!variant.allowBackorder && available < requestedQty) {
                throw new SalesServiceError(
                    "INSUFFICIENT_STOCK",
                    `Only ${Math.max(0, available)} left in stock for ${variant.productName} (${variant.label}).`,
                );
            }
        }

        // 7. Compute order discount & totals
        const subtotalKobo = preparedItems.reduce(
            (sum, item) => sum + item.lineTotalKobo,
            0,
        );
        let discountKobo = input.discountKobo;
        let discountCodeSnapshot: string | null = null;

        if (input.discountId) {
            const [discount] = await tx
                .select()
                .from(discounts)
                .where(
                    and(
                        eq(discounts.vendorId, ctx.vendorId),
                        eq(discounts.id, input.discountId),
                    ),
                )
                .for("update");

            if (!discount || !discount.isActive) {
                throw new SalesServiceError(
                    "NOT_FOUND",
                    "Selected discount is not active.",
                );
            }
            if (discount.startsAt > now || (discount.endsAt && discount.endsAt < now)) {
                throw new SalesServiceError(
                    "INVALID_STATE",
                    "This discount is not currently valid.",
                );
            }
            if (subtotalKobo < discount.minOrderKobo) {
                throw new SalesServiceError(
                    "VALIDATION",
                    "Order subtotal does not meet the minimum amount for this discount.",
                );
            }
            if (discount.maxUses !== null && discount.usedCount >= discount.maxUses) {
                throw new SalesServiceError(
                    "CONFLICT",
                    "This discount has reached its maximum usage limit.",
                );
            }

            discountKobo =
                discount.type === "PERCENTAGE"
                    ? Math.min(
                        subtotalKobo,
                        Math.round((subtotalKobo * discount.value) / 100),
                    )
                    : Math.min(subtotalKobo, discount.value);
            discountCodeSnapshot = discount.code ?? discount.name;

            await tx
                .update(discounts)
                .set({ usedCount: sql`${discounts.usedCount} + 1` })
                .where(
                    and(
                        eq(discounts.vendorId, ctx.vendorId),
                        eq(discounts.id, discount.id),
                    ),
                );
        } else if (discountKobo > subtotalKobo) {
            throw new SalesServiceError(
                "VALIDATION",
                "Order discount cannot exceed the items subtotal.",
            );
        }

        const totals = calculateOrderTotals({
            lineTotalsKobo: preparedItems.map((i) => i.lineTotalKobo),
            discountKobo,
            taxKobo: input.taxKobo,
            deliveryFeeKobo: input.deliveryFeeKobo,
        });

        const amountPaidKobo = input.payments.reduce(
            (sum, p) => sum + p.amountKobo,
            0,
        );
        if (amountPaidKobo > totals.totalKobo) {
            throw new SalesServiceError(
                "VALIDATION",
                "Total payment cannot exceed the order total.",
            );
        }

        const paymentStatus = derivePaymentStatus(totals.totalKobo, amountPaidKobo);
        const hasTrackedItems = trackedQtyByVariant.size > 0;
        const deductImmediately =
            input.fulfillmentStatus === "DISPATCHED" ||
            input.fulfillmentStatus === "COMPLETED";
        const stockState: OrderStockState = !hasTrackedItems
            ? "NONE"
            : deductImmediately
                ? "DEDUCTED"
                : "RESERVED";

        // 8. Atomically allocate next order code (e.g. ORD-1001)
        const [vendorSeq] = await tx
            .update(vendors)
            .set({ nextOrderSeq: sql`${vendors.nextOrderSeq} + 1` })
            .where(eq(vendors.id, ctx.vendorId))
            .returning({
                orderPrefix: vendors.orderPrefix,
                nextOrderSeq: vendors.nextOrderSeq,
            });

        if (!vendorSeq) {
            throw new SalesServiceError("NOT_FOUND", "Workspace was not found.");
        }
        const orderCode = formatOrderCode(
            vendorSeq.orderPrefix,
            vendorSeq.nextOrderSeq - 1,
        );

        // 9. Insert order + line items
        const [order] = await tx
            .insert(orders)
            .values({
                vendorId: ctx.vendorId,
                customerId: customer.id,
                salesChannelId: input.salesChannelId ?? null,
                discountId: input.discountId ?? null,
                createdByUserId: ctx.userId,
                discountCodeSnapshot,
                orderCode,
                captureMethod: input.captureMethod,
                fulfillmentMode: input.fulfillmentMode,
                paymentStatus,
                fulfillmentStatus: input.fulfillmentStatus,
                stockState,
                subtotalKobo: totals.subtotalKobo,
                discountKobo: totals.discountKobo,
                taxKobo: totals.taxKobo,
                deliveryFeeKobo: totals.deliveryFeeKobo,
                totalKobo: totals.totalKobo,
                amountPaidKobo,
                amountRefundedKobo: 0,
                deliveryZoneName: input.deliveryZoneName ?? null,
                deliveryAddress: input.deliveryAddress ?? null,
                notes: input.notes ?? null,
                orderedAt,
                paymentDueDate: input.paymentDueDate ?? null,
            })
            .returning();

        await tx.insert(orderItems).values(
            preparedItems.map((item) => ({
                vendorId: ctx.vendorId,
                orderId: order.id,
                ...item,
            })),
        );

        // 10. Apply stock reservation or immediate deduction
        for (const [variantId, qty] of trackedQtyByVariant) {
            const variant = variantMap.get(variantId)!;
            if (deductImmediately) {
                const newStockQty = variant.stockQuantity - qty;
                await tx
                    .update(productVariants)
                    .set({ stockQuantity: newStockQty })
                    .where(
                        and(
                            eq(productVariants.vendorId, ctx.vendorId),
                            eq(productVariants.id, variantId),
                        ),
                    );

                await tx.insert(inventoryMovements).values({
                    vendorId: ctx.vendorId,
                    variantId,
                    orderId: order.id,
                    actorUserId: ctx.userId,
                    changeQty: -qty,
                    balanceAfter: newStockQty,
                    unitCostKobo: variant.costPriceKobo,
                    reason: "SALE",
                    note: `Order ${orderCode}`,
                });
            } else {
                await tx
                    .update(productVariants)
                    .set({ reservedQuantity: variant.reservedQuantity + qty })
                    .where(
                        and(
                            eq(productVariants.vendorId, ctx.vendorId),
                            eq(productVariants.id, variantId),
                        ),
                    );
            }
        }

        // 11. Record upfront payment splits into the unified ledger
        if (input.payments.length > 0) {
            await tx.insert(ledgerEntries).values(
                input.payments.map((payment) => ({
                    vendorId: ctx.vendorId,
                    accountId: payment.accountId,
                    direction: "IN" as const,
                    entryType: "ORDER_PAYMENT" as const,
                    amountKobo: payment.amountKobo,
                    orderId: order.id,
                    paymentMethod: payment.paymentMethod,
                    reference: payment.reference ?? null,
                    note: payment.note ?? `Payment for ${orderCode}`,
                    occurredAt: orderedAt,
                    actorUserId: ctx.userId,
                })),
            );
        }

        // 12. Audit log
        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_CREATED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode,
                customerId: customer.id,
                totalKobo: totals.totalKobo,
                amountPaidKobo,
                stockState,
            },
        });

        return order;
    });
}

export async function recordOrderPayment(
    ctx: SalesServiceContext,
    input: RecordOrderPaymentInput,
) {
    return db.transaction(async (tx) => {
        const [order] = await tx
            .select()
            .from(orders)
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, input.orderId)),
            )
            .for("update");

        if (!order) {
            throw new SalesServiceError("NOT_FOUND", "Order was not found.");
        }
        if (order.fulfillmentStatus === "CANCELLED") {
            throw new SalesServiceError(
                "INVALID_STATE",
                "Cannot record a payment on a cancelled order.",
            );
        }

        const balanceDueKobo = order.totalKobo - order.amountPaidKobo;
        if (balanceDueKobo <= 0) {
            throw new SalesServiceError(
                "INVALID_STATE",
                "This order is already paid in full.",
            );
        }
        if (input.amountKobo > balanceDueKobo) {
            throw new SalesServiceError(
                "VALIDATION",
                "Payment amount exceeds the remaining balance on this order.",
            );
        }

        await verifyActiveAccounts(tx, ctx.vendorId, [input.accountId]);

        const newAmountPaidKobo = order.amountPaidKobo + input.amountKobo;
        const newPaymentStatus = derivePaymentStatus(
            order.totalKobo,
            newAmountPaidKobo,
            order.amountRefundedKobo,
        );

        await tx.insert(ledgerEntries).values({
            vendorId: ctx.vendorId,
            accountId: input.accountId,
            direction: "IN",
            entryType: "ORDER_PAYMENT",
            amountKobo: input.amountKobo,
            orderId: order.id,
            paymentMethod: input.paymentMethod,
            reference: input.reference ?? null,
            note: input.note ?? `Payment for ${order.orderCode}`,
            occurredAt: input.occurredAt ?? new Date(),
            actorUserId: ctx.userId,
        });

        const [updated] = await tx
            .update(orders)
            .set({
                amountPaidKobo: newAmountPaidKobo,
                paymentStatus: newPaymentStatus,
            })
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)),
            )
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_PAYMENT_RECORDED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode: order.orderCode,
                amountKobo: input.amountKobo,
                paymentMethod: input.paymentMethod,
                paymentStatus: newPaymentStatus,
            },
        });

        return updated;
    });
}

export async function updateFulfillmentStatus(
    ctx: SalesServiceContext,
    input: UpdateFulfillmentStatusInput,
) {
    return db.transaction(async (tx) => {
        const [order] = await tx
            .select()
            .from(orders)
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, input.orderId)),
            )
            .for("update");

        if (!order) {
            throw new SalesServiceError("NOT_FOUND", "Order was not found.");
        }
        if (order.fulfillmentStatus === input.fulfillmentStatus) {
            return order;
        }
        if (
            !canTransitionFulfillment(order.fulfillmentStatus, input.fulfillmentStatus)
        ) {
            throw new SalesServiceError(
                "INVALID_STATE",
                `Cannot move order from ${order.fulfillmentStatus} to ${input.fulfillmentStatus}.`,
            );
        }

        let nextStockState: OrderStockState = order.stockState;

        // Transition RESERVED -> DEDUCTED when order leaves the shop
        if (order.stockState === "RESERVED") {
            const items = await tx
                .select({
                    variantId: orderItems.variantId,
                    quantity: orderItems.quantity,
                })
                .from(orderItems)
                .where(
                    and(
                        eq(orderItems.vendorId, ctx.vendorId),
                        eq(orderItems.orderId, order.id),
                    ),
                );

            const qtyByVariant = new Map<string, number>();
            for (const item of items) {
                if (!item.variantId) continue;
                qtyByVariant.set(
                    item.variantId,
                    (qtyByVariant.get(item.variantId) ?? 0) + item.quantity,
                );
            }

            const sortedIds = [...qtyByVariant.keys()].sort();
            if (sortedIds.length > 0) {
                const lockedVariants = await tx
                    .select()
                    .from(productVariants)
                    .where(
                        and(
                            eq(productVariants.vendorId, ctx.vendorId),
                            inArray(productVariants.id, sortedIds),
                        ),
                    )
                    .orderBy(productVariants.id)
                    .for("update");

                for (const variant of lockedVariants) {
                    if (!variant.trackStock) continue;
                    const qty = qtyByVariant.get(variant.id) ?? 0;
                    if (qty <= 0) continue;

                    const newReservedQty = Math.max(0, variant.reservedQuantity - qty);
                    const newStockQty = variant.stockQuantity - qty;

                    await tx
                        .update(productVariants)
                        .set({
                            reservedQuantity: newReservedQty,
                            stockQuantity: newStockQty,
                        })
                        .where(
                            and(
                                eq(productVariants.vendorId, ctx.vendorId),
                                eq(productVariants.id, variant.id),
                            ),
                        );

                    await tx.insert(inventoryMovements).values({
                        vendorId: ctx.vendorId,
                        variantId: variant.id,
                        orderId: order.id,
                        actorUserId: ctx.userId,
                        changeQty: -qty,
                        balanceAfter: newStockQty,
                        unitCostKobo: variant.costPriceKobo,
                        reason: "SALE",
                        note: input.note ?? `Order ${order.orderCode} dispatched`,
                    });
                }
            }

            nextStockState = "DEDUCTED";
        }

        const [updated] = await tx
            .update(orders)
            .set({
                fulfillmentStatus: input.fulfillmentStatus,
                stockState: nextStockState,
            })
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)),
            )
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_FULFILLMENT_UPDATED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode: order.orderCode,
                from: order.fulfillmentStatus,
                to: input.fulfillmentStatus,
                stockState: nextStockState,
            },
        });

        return updated;
    });
}

export async function cancelOrder(
    ctx: SalesServiceContext,
    input: CancelOrderInput,
) {
    return db.transaction(async (tx) => {
        const [order] = await tx
            .select()
            .from(orders)
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, input.orderId)),
            )
            .for("update");

        if (!order) {
            throw new SalesServiceError("NOT_FOUND", "Order was not found.");
        }
        if (order.fulfillmentStatus === "CANCELLED") {
            throw new SalesServiceError(
                "INVALID_STATE",
                "This order is already cancelled.",
            );
        }
        if (order.fulfillmentStatus === "COMPLETED") {
            throw new SalesServiceError(
                "INVALID_STATE",
                "Completed orders cannot be cancelled. Issue a refund or log a stock adjustment instead.",
            );
        }

        // 1. Reverse stock depending on current stockState
        if (order.stockState === "RESERVED" || order.stockState === "DEDUCTED") {
            const items = await tx
                .select({
                    variantId: orderItems.variantId,
                    quantity: orderItems.quantity,
                    unitCostKobo: orderItems.unitCostKobo,
                })
                .from(orderItems)
                .where(
                    and(
                        eq(orderItems.vendorId, ctx.vendorId),
                        eq(orderItems.orderId, order.id),
                    ),
                );

            const qtyByVariant = new Map<
                string,
                { qty: number; unitCostKobo: number | null }
            >();
            for (const item of items) {
                if (!item.variantId) continue;
                const prev = qtyByVariant.get(item.variantId);
                qtyByVariant.set(item.variantId, {
                    qty: (prev?.qty ?? 0) + item.quantity,
                    unitCostKobo: prev?.unitCostKobo ?? item.unitCostKobo,
                });
            }

            const sortedIds = [...qtyByVariant.keys()].sort();
            if (sortedIds.length > 0) {
                const lockedVariants = await tx
                    .select()
                    .from(productVariants)
                    .where(
                        and(
                            eq(productVariants.vendorId, ctx.vendorId),
                            inArray(productVariants.id, sortedIds),
                        ),
                    )
                    .orderBy(productVariants.id)
                    .for("update");

                for (const variant of lockedVariants) {
                    if (!variant.trackStock) continue;
                    const entry = qtyByVariant.get(variant.id);
                    if (!entry || entry.qty <= 0) continue;

                    if (order.stockState === "RESERVED") {
                        await tx
                            .update(productVariants)
                            .set({
                                reservedQuantity: Math.max(
                                    0,
                                    variant.reservedQuantity - entry.qty,
                                ),
                            })
                            .where(
                                and(
                                    eq(productVariants.vendorId, ctx.vendorId),
                                    eq(productVariants.id, variant.id),
                                ),
                            );
                    } else {
                        const newStockQty = variant.stockQuantity + entry.qty;
                        await tx
                            .update(productVariants)
                            .set({ stockQuantity: newStockQty })
                            .where(
                                and(
                                    eq(productVariants.vendorId, ctx.vendorId),
                                    eq(productVariants.id, variant.id),
                                ),
                            );

                        await tx.insert(inventoryMovements).values({
                            vendorId: ctx.vendorId,
                            variantId: variant.id,
                            orderId: order.id,
                            actorUserId: ctx.userId,
                            changeQty: entry.qty,
                            balanceAfter: newStockQty,
                            unitCostKobo: entry.unitCostKobo,
                            reason: "ORDER_CANCELLED",
                            note: `Cancelled ${order.orderCode}: ${input.cancelReason}`,
                        });
                    }
                }
            }
        }

        // 2. Optional inline refund if buyer already paid
        let nextRefundedKobo = order.amountRefundedKobo;
        let nextPaymentStatus = order.paymentStatus;

        if (input.refund) {
            const refundableKobo = order.amountPaidKobo - order.amountRefundedKobo;
            if (input.refund.amountKobo > refundableKobo) {
                throw new SalesServiceError(
                    "VALIDATION",
                    "Refund amount exceeds the refundable amount paid on this order.",
                );
            }

            await verifyActiveAccounts(tx, ctx.vendorId, [input.refund.accountId]);

            await tx.insert(ledgerEntries).values({
                vendorId: ctx.vendorId,
                accountId: input.refund.accountId,
                direction: "OUT",
                entryType: "ORDER_REFUND",
                amountKobo: input.refund.amountKobo,
                orderId: order.id,
                paymentMethod: input.refund.paymentMethod,
                reference: input.refund.reference ?? null,
                note:
                    input.refund.note ??
                    `Refund for cancelled order ${order.orderCode}: ${input.cancelReason}`,
                occurredAt: new Date(),
                actorUserId: ctx.userId,
            });

            nextRefundedKobo = order.amountRefundedKobo + input.refund.amountKobo;
            nextPaymentStatus = derivePaymentStatus(
                order.totalKobo,
                order.amountPaidKobo,
                nextRefundedKobo,
            );
        }

        const [updated] = await tx
            .update(orders)
            .set({
                fulfillmentStatus: "CANCELLED",
                stockState: "NONE",
                amountRefundedKobo: nextRefundedKobo,
                paymentStatus: nextPaymentStatus,
                cancelledAt: new Date(),
                cancelReason: input.cancelReason,
            })
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)),
            )
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_CANCELLED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode: order.orderCode,
                previousStockState: order.stockState,
                cancelReason: input.cancelReason,
                refundedKobo: input.refund?.amountKobo ?? 0,
            },
        });

        return updated;
    });
}

export async function refundOrderPayment(
    ctx: SalesServiceContext,
    input: RefundOrderPaymentInput,
) {
    return db.transaction(async (tx) => {
        const [order] = await tx
            .select()
            .from(orders)
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, input.orderId)),
            )
            .for("update");

        if (!order) {
            throw new SalesServiceError("NOT_FOUND", "Order was not found.");
        }

        const refundableKobo = order.amountPaidKobo - order.amountRefundedKobo;
        if (refundableKobo <= 0) {
            throw new SalesServiceError(
                "INVALID_STATE",
                "There is no refundable balance left on this order.",
            );
        }
        if (input.amountKobo > refundableKobo) {
            throw new SalesServiceError(
                "VALIDATION",
                "Refund amount exceeds the amount paid on this order.",
            );
        }

        await verifyActiveAccounts(tx, ctx.vendorId, [input.accountId]);

        const nextRefundedKobo = order.amountRefundedKobo + input.amountKobo;
        const nextPaymentStatus = derivePaymentStatus(
            order.totalKobo,
            order.amountPaidKobo,
            nextRefundedKobo,
        );

        await tx.insert(ledgerEntries).values({
            vendorId: ctx.vendorId,
            accountId: input.accountId,
            direction: "OUT",
            entryType: "ORDER_REFUND",
            amountKobo: input.amountKobo,
            orderId: order.id,
            paymentMethod: input.paymentMethod,
            reference: input.reference ?? null,
            note: input.note ?? `Refund for ${order.orderCode}`,
            occurredAt: input.occurredAt ?? new Date(),
            actorUserId: ctx.userId,
        });

        const [updated] = await tx
            .update(orders)
            .set({
                amountRefundedKobo: nextRefundedKobo,
                paymentStatus: nextPaymentStatus,
            })
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)),
            )
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_REFUNDED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode: order.orderCode,
                amountKobo: input.amountKobo,
                paymentMethod: input.paymentMethod,
                paymentStatus: nextPaymentStatus,
            },
        });

        return updated;
    });
}

/**
 * Moves a RESERVED order's tracked items to DEDUCTED inside an active transaction.
 * Locks variants in sorted ID order to prevent deadlocks.
 */
async function deductReservedStockInTx(
    tx: DbTx,
    ctx: SalesServiceContext,
    order: { id: string; orderCode: string; stockState: OrderStockState },
    note?: string | null,
): Promise<OrderStockState> {
    if (order.stockState !== "RESERVED") return order.stockState;

    const items = await tx
        .select({
            variantId: orderItems.variantId,
            quantity: orderItems.quantity,
        })
        .from(orderItems)
        .where(
            and(
                eq(orderItems.vendorId, ctx.vendorId),
                eq(orderItems.orderId, order.id),
            ),
        );

    const qtyByVariant = new Map<string, number>();
    for (const item of items) {
        if (!item.variantId) continue;
        qtyByVariant.set(
            item.variantId,
            (qtyByVariant.get(item.variantId) ?? 0) + item.quantity,
        );
    }

    const sortedIds = [...qtyByVariant.keys()].sort();
    if (sortedIds.length > 0) {
        const lockedVariants = await tx
            .select()
            .from(productVariants)
            .where(
                and(
                    eq(productVariants.vendorId, ctx.vendorId),
                    inArray(productVariants.id, sortedIds),
                ),
            )
            .orderBy(productVariants.id)
            .for("update");

        for (const variant of lockedVariants) {
            if (!variant.trackStock) continue;
            const qty = qtyByVariant.get(variant.id) ?? 0;
            if (qty <= 0) continue;

            const newReservedQty = Math.max(0, variant.reservedQuantity - qty);
            const newStockQty = variant.stockQuantity - qty;

            await tx
                .update(productVariants)
                .set({
                    reservedQuantity: newReservedQty,
                    stockQuantity: newStockQty,
                })
                .where(
                    and(
                        eq(productVariants.vendorId, ctx.vendorId),
                        eq(productVariants.id, variant.id),
                    ),
                );

            await tx.insert(inventoryMovements).values({
                vendorId: ctx.vendorId,
                variantId: variant.id,
                orderId: order.id,
                actorUserId: ctx.userId,
                changeQty: -qty,
                balanceAfter: newStockQty,
                unitCostKobo: variant.costPriceKobo,
                reason: "SALE",
                note: note ?? `Order ${order.orderCode} dispatched`,
            });
        }
    }

    return "DEDUCTED";
}

export async function editUnfulfilledOrder(
    ctx: SalesServiceContext,
    input: EditUnfulfilledOrderInput,
) {
    return db.transaction(async (tx) => {
        const [order] = await tx
            .select()
            .from(orders)
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, input.orderId)),
            )
            .for("update");

        if (!order) {
            throw new SalesServiceError("NOT_FOUND", "Order was not found.");
        }
        if (order.fulfillmentStatus !== "UNFULFILLED") {
            throw new SalesServiceError(
                "INVALID_STATE",
                "Only pending (unfulfilled) orders can be edited.",
            );
        }

        let nextSubtotalKobo = order.subtotalKobo;
        let nextStockState: OrderStockState = order.stockState;

        if (input.items) {
            const existingItems = await tx
                .select({
                    variantId: orderItems.variantId,
                    quantity: orderItems.quantity,
                })
                .from(orderItems)
                .where(
                    and(
                        eq(orderItems.vendorId, ctx.vendorId),
                        eq(orderItems.orderId, order.id),
                    ),
                );

            const oldQtyByVariant = new Map<string, number>();
            if (order.stockState === "RESERVED") {
                for (const item of existingItems) {
                    if (!item.variantId) continue;
                    oldQtyByVariant.set(
                        item.variantId,
                        (oldQtyByVariant.get(item.variantId) ?? 0) + item.quantity,
                    );
                }
            }

            const newVariantIds = input.items
                .map((i) => i.variantId)
                .filter((id): id is string => Boolean(id));
            const allVariantIds = [
                ...new Set([...oldQtyByVariant.keys(), ...newVariantIds]),
            ].sort();

            const variantMap = new Map<
                string,
                {
                    id: string;
                    label: string;
                    sellingPriceKobo: number;
                    costPriceKobo: number | null;
                    trackStock: boolean;
                    allowBackorder: boolean;
                    stockQuantity: number;
                    reservedQuantity: number;
                    productName: string;
                    productUnit: string | null;
                }
            >();
            const tiersByVariant = new Map<
                string,
                Array<{ minQty: number; unitPriceKobo: number }>
            >();

            if (allVariantIds.length > 0) {
                const lockedVariants = await tx
                    .select({
                        id: productVariants.id,
                        label: productVariants.label,
                        sellingPriceKobo: productVariants.sellingPriceKobo,
                        costPriceKobo: productVariants.costPriceKobo,
                        trackStock: productVariants.trackStock,
                        allowBackorder: productVariants.allowBackorder,
                        stockQuantity: productVariants.stockQuantity,
                        reservedQuantity: productVariants.reservedQuantity,
                        productName: products.name,
                        productUnit: products.unit,
                    })
                    .from(productVariants)
                    .innerJoin(
                        products,
                        and(
                            eq(products.vendorId, productVariants.vendorId),
                            eq(products.id, productVariants.productId),
                        ),
                    )
                    .where(
                        and(
                            eq(productVariants.vendorId, ctx.vendorId),
                            inArray(productVariants.id, allVariantIds),
                        ),
                    )
                    .orderBy(productVariants.id)
                    .for("update");

                for (const v of lockedVariants) {
                    variantMap.set(v.id, v);
                }
                for (const reqId of newVariantIds) {
                    if (!variantMap.has(reqId)) {
                        throw new SalesServiceError(
                            "NOT_FOUND",
                            "One or more selected products were not found.",
                        );
                    }
                }

                const tiers = await tx
                    .select({
                        variantId: productPriceTiers.variantId,
                        minQty: productPriceTiers.minQty,
                        unitPriceKobo: productPriceTiers.unitPriceKobo,
                    })
                    .from(productPriceTiers)
                    .where(
                        and(
                            eq(productPriceTiers.vendorId, ctx.vendorId),
                            inArray(productPriceTiers.variantId, allVariantIds),
                        ),
                    );

                for (const tier of tiers) {
                    const list = tiersByVariant.get(tier.variantId) ?? [];
                    list.push({ minQty: tier.minQty, unitPriceKobo: tier.unitPriceKobo });
                    tiersByVariant.set(tier.variantId, list);
                }
            }

            const newTrackedQtyByVariant = new Map<string, number>();
            const preparedItems = input.items.map((item) => {
                if (item.variantId) {
                    const variant = variantMap.get(item.variantId)!;
                    const unitPriceKobo =
                        item.unitPriceKobo ??
                        resolveTieredUnitPriceKobo(
                            variant.sellingPriceKobo,
                            item.quantity,
                            tiersByVariant.get(variant.id) ?? [],
                        );
                    const lineTotalKobo = calculateLineTotalKobo(
                        item.quantity,
                        unitPriceKobo,
                        item.discountKobo,
                    );
                    if (lineTotalKobo < 0) {
                        throw new SalesServiceError(
                            "VALIDATION",
                            `Discount on "${variant.productName}" exceeds line subtotal.`,
                        );
                    }
                    if (variant.trackStock) {
                        newTrackedQtyByVariant.set(
                            variant.id,
                            (newTrackedQtyByVariant.get(variant.id) ?? 0) + item.quantity,
                        );
                    }
                    return {
                        variantId: variant.id,
                        itemNameSnapshot: variant.productName,
                        variantLabelSnapshot: variant.label,
                        unitLabelSnapshot: variant.productUnit,
                        quantity: item.quantity,
                        unitPriceKobo,
                        unitCostKobo: variant.costPriceKobo,
                        discountKobo: item.discountKobo,
                        lineTotalKobo,
                    };
                }

                const unitPriceKobo = item.unitPriceKobo ?? 0;
                const lineTotalKobo = calculateLineTotalKobo(
                    item.quantity,
                    unitPriceKobo,
                    item.discountKobo,
                );
                if (lineTotalKobo < 0) {
                    throw new SalesServiceError(
                        "VALIDATION",
                        `Discount on "${item.customName}" exceeds line subtotal.`,
                    );
                }
                return {
                    variantId: null,
                    itemNameSnapshot: item.customName!,
                    variantLabelSnapshot: null,
                    unitLabelSnapshot: item.customUnitLabel ?? null,
                    quantity: item.quantity,
                    unitPriceKobo,
                    unitCostKobo: item.unitCostKobo ?? null,
                    discountKobo: item.discountKobo,
                    lineTotalKobo,
                };
            });

            // Verify stock availability for any net reservation increase
            for (const variantId of allVariantIds) {
                const variant = variantMap.get(variantId);
                if (!variant || !variant.trackStock) continue;
                const oldQty = oldQtyByVariant.get(variantId) ?? 0;
                const newQty = newTrackedQtyByVariant.get(variantId) ?? 0;
                const delta = newQty - oldQty;
                if (delta > 0) {
                    const available = variant.stockQuantity - variant.reservedQuantity;
                    if (!variant.allowBackorder && available < delta) {
                        throw new SalesServiceError(
                            "INSUFFICIENT_STOCK",
                            `Only ${Math.max(0, available)} additional unit(s) available for ${variant.productName} (${variant.label}).`,
                        );
                    }
                }
            }

            // Apply reservation diffs
            for (const variantId of allVariantIds) {
                const variant = variantMap.get(variantId);
                if (!variant || !variant.trackStock) continue;
                const oldQty = oldQtyByVariant.get(variantId) ?? 0;
                const newQty = newTrackedQtyByVariant.get(variantId) ?? 0;
                const delta = newQty - oldQty;
                if (delta !== 0) {
                    await tx
                        .update(productVariants)
                        .set({
                            reservedQuantity: Math.max(0, variant.reservedQuantity + delta),
                        })
                        .where(
                            and(
                                eq(productVariants.vendorId, ctx.vendorId),
                                eq(productVariants.id, variantId),
                            ),
                        );
                }
            }

            await tx
                .delete(orderItems)
                .where(
                    and(
                        eq(orderItems.vendorId, ctx.vendorId),
                        eq(orderItems.orderId, order.id),
                    ),
                );

            await tx.insert(orderItems).values(
                preparedItems.map((item) => ({
                    vendorId: ctx.vendorId,
                    orderId: order.id,
                    ...item,
                })),
            );

            nextSubtotalKobo = preparedItems.reduce(
                (sum, item) => sum + item.lineTotalKobo,
                0,
            );
            nextStockState = newTrackedQtyByVariant.size > 0 ? "RESERVED" : "NONE";
        }

        const nextDiscountKobo = input.discountKobo ?? order.discountKobo;
        const nextTaxKobo = input.taxKobo ?? order.taxKobo;
        const nextDeliveryFeeKobo = input.deliveryFeeKobo ?? order.deliveryFeeKobo;

        if (nextDiscountKobo > nextSubtotalKobo) {
            throw new SalesServiceError(
                "VALIDATION",
                "Order discount cannot exceed the items subtotal.",
            );
        }

        const nextTotalKobo =
            nextSubtotalKobo - nextDiscountKobo + nextTaxKobo + nextDeliveryFeeKobo;

        if (nextTotalKobo < order.amountPaidKobo) {
            throw new SalesServiceError(
                "VALIDATION",
                "Order total cannot be lower than the amount already paid. Issue a refund first.",
            );
        }

        const nextPaymentStatus = derivePaymentStatus(
            nextTotalKobo,
            order.amountPaidKobo,
            order.amountRefundedKobo,
        );

        const [updated] = await tx
            .update(orders)
            .set({
                fulfillmentMode: input.fulfillmentMode ?? order.fulfillmentMode,
                stockState: nextStockState,
                subtotalKobo: nextSubtotalKobo,
                discountKobo: nextDiscountKobo,
                taxKobo: nextTaxKobo,
                deliveryFeeKobo: nextDeliveryFeeKobo,
                totalKobo: nextTotalKobo,
                paymentStatus: nextPaymentStatus,
                deliveryZoneName:
                    input.deliveryZoneName !== undefined
                        ? input.deliveryZoneName
                        : order.deliveryZoneName,
                deliveryAddress:
                    input.deliveryAddress !== undefined
                        ? input.deliveryAddress
                        : order.deliveryAddress,
                paymentDueDate:
                    input.paymentDueDate !== undefined
                        ? input.paymentDueDate
                        : order.paymentDueDate,
                notes: input.notes !== undefined ? input.notes : order.notes,
            })
            .where(and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)))
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_EDITED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode: order.orderCode,
                previousTotalKobo: order.totalKobo,
                nextTotalKobo,
            },
        });

        return updated;
    });
}

export async function assignDispatchAndQuote(
    ctx: SalesServiceContext,
    input: AssignDispatchAndQuoteInput,
) {
    return db.transaction(async (tx) => {
        const [order] = await tx
            .select()
            .from(orders)
            .where(
                and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, input.orderId)),
            )
            .for("update");

        if (!order) {
            throw new SalesServiceError("NOT_FOUND", "Order was not found.");
        }
        if (order.fulfillmentStatus === "CANCELLED") {
            throw new SalesServiceError(
                "INVALID_STATE",
                "Cannot assign dispatch to a cancelled order.",
            );
        }
        if (order.fulfillmentStatus === "COMPLETED") {
            throw new SalesServiceError(
                "INVALID_STATE",
                "Completed orders cannot be modified or re-dispatched.",
            );
        }

        let nextDeliveryFeeKobo = order.deliveryFeeKobo;
        let nextRiderFeeKobo = order.riderFeeKobo;
        let nextTotalKobo = order.totalKobo;
        let nextPaymentStatus = order.paymentStatus;

        if (input.feeCollection === "BUYER_PAYS_RIDER") {
            // Informational only — never inflates vendor revenue or totalKobo
            nextRiderFeeKobo = input.deliveryFeeKobo ?? null;
        } else if (input.feeCollection === "BUYER_PAYS_VENDOR") {
            nextDeliveryFeeKobo = input.deliveryFeeKobo ?? 0;
            nextRiderFeeKobo = null;
            nextTotalKobo =
                order.subtotalKobo -
                order.discountKobo +
                order.taxKobo +
                nextDeliveryFeeKobo;

            if (nextTotalKobo < order.amountPaidKobo) {
                throw new SalesServiceError(
                    "VALIDATION",
                    "Updated total cannot be lower than the amount already paid.",
                );
            }

            nextPaymentStatus = derivePaymentStatus(
                nextTotalKobo,
                order.amountPaidKobo,
                order.amountRefundedKobo,
            );
        }

        if (input.vendorPaidRider) {
            await verifyActiveAccounts(tx, ctx.vendorId, [
                input.vendorPaidRider.accountId,
            ]);

            await tx.insert(ledgerEntries).values({
                vendorId: ctx.vendorId,
                accountId: input.vendorPaidRider.accountId,
                direction: "OUT",
                entryType: "RIDER_PAYOUT",
                amountKobo: input.vendorPaidRider.amountKobo,
                orderId: order.id,
                paymentMethod: input.vendorPaidRider.paymentMethod,
                reference: input.vendorPaidRider.reference ?? null,
                note:
                    input.vendorPaidRider.note ??
                    `Dispatch rider payout for ${order.orderCode}`,
                occurredAt: new Date(),
                actorUserId: ctx.userId,
            });
        }

        let nextFulfillmentStatus = order.fulfillmentStatus;
        let nextStockState: OrderStockState = order.stockState;

        if (input.markDispatched && order.fulfillmentStatus === "UNFULFILLED") {
            nextStockState = await deductReservedStockInTx(
                tx,
                ctx,
                order,
                input.note ?? `Order ${order.orderCode} dispatched`,
            );
            nextFulfillmentStatus = "DISPATCHED";
        }

        const [updated] = await tx
            .update(orders)
            .set({
                riderName: input.riderName ?? order.riderName,
                riderPhone: normalizeCustomerPhone(input.riderPhone) ?? order.riderPhone,
                riderFeeKobo: nextRiderFeeKobo,
                estimatedDeliveryNote:
                    input.estimatedDeliveryNote ?? order.estimatedDeliveryNote,
                deliveryFeeKobo: nextDeliveryFeeKobo,
                totalKobo: nextTotalKobo,
                paymentStatus: nextPaymentStatus,
                fulfillmentStatus: nextFulfillmentStatus,
                stockState: nextStockState,
            })
            .where(and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)))
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "ORDER_DISPATCH_ASSIGNED",
            entityType: "ORDER",
            entityId: order.id,
            metadata: {
                orderCode: order.orderCode,
                feeCollection: input.feeCollection,
                riderName: updated.riderName,
                deliveryFeeKobo: nextDeliveryFeeKobo,
                riderFeeKobo: nextRiderFeeKobo,
                vendorPaidRiderKobo: input.vendorPaidRider?.amountKobo ?? 0,
                fulfillmentStatus: nextFulfillmentStatus,
            },
        });

        return updated;
    });
}

export async function batchUpdateFulfillmentStatus(
    ctx: SalesServiceContext,
    input: BatchUpdateFulfillmentStatusInput,
) {
    return db.transaction(async (tx) => {
        const uniqueOrderIds = [...new Set(input.orderIds)].sort();
        const lockedOrders = await tx
            .select()
            .from(orders)
            .where(
                and(
                    eq(orders.vendorId, ctx.vendorId),
                    inArray(orders.id, uniqueOrderIds),
                ),
            )
            .orderBy(orders.id)
            .for("update");

        if (lockedOrders.length !== uniqueOrderIds.length) {
            throw new SalesServiceError(
                "NOT_FOUND",
                "One or more selected orders were not found.",
            );
        }

        const updatedIds: string[] = [];
        const normalizedRiderPhone = normalizeCustomerPhone(input.riderPhone);

        for (const order of lockedOrders) {
            if (order.fulfillmentStatus === input.fulfillmentStatus) continue;
            if (
                !canTransitionFulfillment(
                    order.fulfillmentStatus,
                    input.fulfillmentStatus,
                )
            ) {
                throw new SalesServiceError(
                    "INVALID_STATE",
                    `Order ${order.orderCode} cannot move from ${order.fulfillmentStatus} to ${input.fulfillmentStatus}.`,
                );
            }

            const nextStockState = await deductReservedStockInTx(
                tx,
                ctx,
                order,
                input.note ?? `Batch update for ${order.orderCode}`,
            );

            await tx
                .update(orders)
                .set({
                    fulfillmentStatus: input.fulfillmentStatus,
                    stockState: nextStockState,
                    ...(input.riderName ? { riderName: input.riderName } : {}),
                    ...(normalizedRiderPhone ? { riderPhone: normalizedRiderPhone } : {}),
                    ...(input.estimatedDeliveryNote
                        ? { estimatedDeliveryNote: input.estimatedDeliveryNote }
                        : {}),
                })
                .where(and(eq(orders.vendorId, ctx.vendorId), eq(orders.id, order.id)));

            await tx.insert(auditLogs).values({
                vendorId: ctx.vendorId,
                actorUserId: ctx.userId,
                action: "ORDER_FULFILLMENT_UPDATED",
                entityType: "ORDER",
                entityId: order.id,
                metadata: {
                    orderCode: order.orderCode,
                    from: order.fulfillmentStatus,
                    to: input.fulfillmentStatus,
                    stockState: nextStockState,
                    batch: true,
                },
            });

            updatedIds.push(order.id);
        }

        return { updatedCount: updatedIds.length, updatedIds };
    });
}

export async function updateCustomer(
    ctx: SalesServiceContext,
    input: UpdateCustomerInput,
) {
    return db.transaction(async (tx) => {
        const [existing] = await tx
            .select({ id: customers.id, name: customers.name })
            .from(customers)
            .where(
                and(
                    eq(customers.vendorId, ctx.vendorId),
                    eq(customers.id, input.customerId),
                    isNull(customers.deletedAt),
                ),
            )
            .for("update");

        if (!existing) {
            throw new SalesServiceError("NOT_FOUND", "Customer was not found.");
        }

        const normalizedPhone = normalizeCustomerPhone(input.phone);
        const normalizedIg = normalizeInstagramHandle(input.instagramHandle);

        if (normalizedPhone) {
            const [duplicate] = await tx
                .select({ id: customers.id, name: customers.name })
                .from(customers)
                .where(
                    and(
                        eq(customers.vendorId, ctx.vendorId),
                        eq(customers.phone, normalizedPhone),
                        ne(customers.id, existing.id),
                        isNull(customers.deletedAt),
                    ),
                )
                .limit(1);

            if (duplicate) {
                throw new SalesServiceError(
                    "VALIDATION",
                    `Phone number ${normalizedPhone} is already saved on ${duplicate.name}.`,
                );
            }
        }

        const [updated] = await tx
            .update(customers)
            .set({
                name: input.name,
                phone: normalizedPhone,
                instagramHandle: normalizedIg,
                email: input.email,
                defaultAddress: input.defaultAddress,
                notes: input.notes,
            })
            .where(
                and(eq(customers.vendorId, ctx.vendorId), eq(customers.id, existing.id)),
            )
            .returning();

        await tx.insert(auditLogs).values({
            vendorId: ctx.vendorId,
            actorUserId: ctx.userId,
            action: "CUSTOMER_UPDATED",
            entityType: "CUSTOMER",
            entityId: updated.id,
            metadata: { name: updated.name },
        });

        return updated;
    });
}