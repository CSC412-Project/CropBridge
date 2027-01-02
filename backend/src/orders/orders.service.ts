import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { resolveFreshnessThresholds } from '../batches/freshness.util';
import { AuditService } from '../audit/audit.service';
import { CURRENCY } from '../common/currency';
import { getEstimatedTransitHours, type TransitAssessment } from '../common/transit-matrix';
import { DistributorProfilesService } from '../distributors/distributor-profiles.service';
import { resolveRequireVerification } from '../distributors/distributor-verification';
import type { OrderStatus, OrderType, PaymentMethod, UserRole } from '../db/schema';
import type {
  CreateRetailOrderInput,
  CreateRetailRouteInput,
  CreateWholesaleOrderInput,
  ListOrdersQuery,
} from './order.schemas';
import { buildRetailRoutePlan, type RetailRoutePlan } from './retail-routing.util';
import { OrdersRepository } from './orders.repository';
import {
  buildOrderStatusEvent,
  buildWholesaleChildBatch,
  ChildBatchSource,
  groupOrderItemsByOrderId,
  OrderQuoteError,
  OrderTransitionError,
  quoteRetailOrder,
  quoteWholesaleOrder,
  resolveOrderStatusTransition,
  toOrderResponse,
  toOrderTrackingResponse,
  type OrderQuote,
  type OrderQuoteItem,
  type OrderResponse,
  type OrderTrackingResponse,
} from './orders.util';

function mapQuoteError(error: OrderQuoteError): HttpException {
  switch (error.code) {
    case 'BATCH_NOT_FOUND':
      return new NotFoundException(error.message);
    case 'EXPIRED':
    case 'INSUFFICIENT_STOCK':
      return new ConflictException(error.message);
    default:
      return new BadRequestException(error.message);
  }
}

function mapTransitionError(error: OrderTransitionError): HttpException {
  switch (error.code) {
    case 'ORDER_NOT_WHOLESALE':
    case 'ORDER_TYPE_NOT_SUPPORTED':
      return new BadRequestException(error.message);
    case 'ACTOR_NOT_ALLOWED':
      return new ForbiddenException(error.message);
    case 'INVALID_TRANSITION':
      return new ConflictException(error.message);
  }
}

interface CreateOrderParams {
  orderType: OrderType;
  buyerId: string;
  buyerRole: 'DISTRIBUTOR' | 'CUSTOMER';
  sellerId: string;
  sellerRole: UserRole;
  sellerRoleError: string;
  selfPurchaseError: string;
  deliveryLga: string;
  paymentMethod: PaymentMethod | null;
  items: readonly OrderQuoteItem[];
  quote: typeof quoteWholesaleOrder;
  acknowledgeTransitRisk: boolean;
  requireVerifiedDistributor?: boolean;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly ordersRepository: OrdersRepository = new OrdersRepository(),
    private readonly auditService: AuditService = new AuditService(),
    private readonly distributorProfilesService: DistributorProfilesService = new DistributorProfilesService(),
  ) {}

  /**
   * Create a wholesale order (DISTRIBUTOR -> single FARMER seller) inside one
   * PostgreSQL transaction with `SELECT ... FOR UPDATE` batch locks.
   */
  async createWholesale(buyerId: string, input: CreateWholesaleOrderInput): Promise<OrderResponse> {
    await this.distributorProfilesService.assertCanWholesale(buyerId);
    return this.createOrder({
      orderType: 'WHOLESALE',
      buyerId,
      buyerRole: 'DISTRIBUTOR',
      sellerId: input.sellerId,
      sellerRole: 'FARMER',
      sellerRoleError: 'Wholesale orders require a FARMER seller',
      selfPurchaseError: 'A seller cannot buy their own wholesale stock',
      deliveryLga: input.deliveryLga,
      paymentMethod: input.paymentMethod ?? null,
      items: input.items,
      quote: quoteWholesaleOrder,
      acknowledgeTransitRisk: input.acknowledgeTransitRisk,
    });
  }

  /**
   * Create a retail order (CUSTOMER -> single DISTRIBUTOR seller) inside one
   * PostgreSQL transaction with `SELECT ... FOR UPDATE` batch locks. End users
   * never buy directly from farmers.
   */
  async createRetail(buyerId: string, input: CreateRetailOrderInput): Promise<OrderResponse> {
    return this.createOrder({
      orderType: 'RETAIL',
      buyerId,
      buyerRole: 'CUSTOMER',
      sellerId: input.sellerId,
      sellerRole: 'DISTRIBUTOR',
      sellerRoleError: 'Retail orders require a DISTRIBUTOR seller',
      selfPurchaseError: 'A seller cannot buy their own retail stock',
      deliveryLga: input.deliveryLga,
      paymentMethod: input.paymentMethod,
      items: input.items,
      quote: quoteRetailOrder,
      acknowledgeTransitRisk: input.acknowledgeTransitRisk,
      requireVerifiedDistributor: resolveRequireVerification(),
    });
  }

  /**
   * Compute a read-only retail order route for a customer: only VERIFIED
   * distributors covering `deliveryLga` are considered, and their active
   * FEFO batches are selected with transit assessment and NGN totals.
   */
  async routeRetail(input: CreateRetailRouteInput): Promise<RetailRoutePlan> {
    const now = new Date();
    const candidates = await this.ordersRepository.findVerifiedRetailRouteCandidates(
      input.productId,
      input.deliveryLga,
      now,
    );
    return buildRetailRoutePlan(candidates, {
      productId: input.productId,
      quantity: input.quantity,
      deliveryLga: input.deliveryLga,
      now,
    });
  }

  /**
   * Shared transactional order creation for both tiers: verifies the seller
   * role, locks batches with `SELECT ... FOR UPDATE`, prices them with the
   * compute-on-read near-expiry markdown, decrements stock atomically, and
   * inserts the order plus item snapshots. Transit risk is checked and
   * rejected per the tier rules (retail always, wholesale unless
   * `acknowledgeTransitRisk`).
   */
  private async createOrder(params: CreateOrderParams): Promise<OrderResponse> {
    const result = await this.ordersRepository.withTransaction(async (tx) => {
      const seller = await tx.findUserById(params.sellerId);

      if (!seller) {
        throw new NotFoundException('Seller not found');
      }
      if (seller.role !== params.sellerRole) {
        throw new BadRequestException(params.sellerRoleError);
      }
      if (seller.isSuspended) {
        throw new ForbiddenException('Orders cannot be placed with a suspended seller');
      }
      if (seller.id === params.buyerId) {
        throw new BadRequestException(params.selfPurchaseError);
      }
      if (params.requireVerifiedDistributor) {
        const profile = await tx.findDistributorProfileByUserId(seller.id);
        if (!profile || profile.verificationStatus !== 'VERIFIED') {
          throw new ForbiddenException('Retail orders require a VERIFIED distributor seller');
        }
      }

      const batchIds = params.items.map((item) => item.batchId);
      const lockedBatches = await tx.lockBatchesByIds(batchIds);
      if (lockedBatches.some((batch) => batch.isFlagged === true)) {
        throw new BadRequestException('Flagged batches cannot be purchased');
      }
      const now = new Date();
      const thresholds = resolveFreshnessThresholds();

      let quote: OrderQuote;
      try {
        quote = params.quote(
          params.sellerId,
          params.items,
          lockedBatches,
          {
            now,
            thresholds,
          },
          params.deliveryLga,
        );
      } catch (error) {
        if (error instanceof OrderQuoteError) {
          throw mapQuoteError(error);
        }
        throw error;
      }

      // ---- Transit risk enforcement ----
      const hasExceedsShelfLife = quote.lines.some(
        (line) => line.transitAssessment?.transitWarning === 'EXCEEDS_SHELF_LIFE',
      );

      if (params.orderType === 'RETAIL' && hasExceedsShelfLife && !params.acknowledgeTransitRisk) {
        throw new BadRequestException(
          'Cannot create retail order: one or more batches exceed shelf life after estimated transit',
        );
      }

      if (
        params.orderType === 'WHOLESALE' &&
        hasExceedsShelfLife &&
        !params.acknowledgeTransitRisk
      ) {
        throw new BadRequestException(
          'Cannot create wholesale order: one or more batches exceed shelf life after estimated transit. Set acknowledgeTransitRisk=true to override.',
        );
      }
      // ---------------------------------------------------------------------------

      const lockedById = new Map(lockedBatches.map((batch) => [batch.id, batch]));
      for (const line of quote.lines) {
        if (!lockedById.has(line.batchId)) {
          throw new Error('Locked batch missing during stock decrement');
        }
        await tx.decrementBatchQuantity(line.batchId, line.quantity, now);
      }

      const order = await tx.insertOrder({
        orderType: params.orderType,
        buyerId: params.buyerId,
        sellerId: params.sellerId,
        status: 'PENDING',
        paymentMethod: params.paymentMethod,
        currency: CURRENCY,
        totalAmountKobo: quote.totalAmountKobo,
        deliveryLga: params.deliveryLga,
        createdAt: now,
        updatedAt: now,
      });

      if (!order) {
        throw new Error('Failed to create order');
      }

      const insertedItems = await tx.insertOrderItems(
        quote.lines.map((line) => ({
          orderId: order.id,
          batchId: line.batchId,
          quantity: line.quantity,
          unitPriceAtPurchaseKobo: line.unitPriceAtPurchaseKobo,
          discountPercentApplied: line.discountPercentApplied,
        })),
      );

      const createdEvent = await tx.insertOrderStatusEvent(
        buildOrderStatusEvent({
          orderId: order.id,
          fromStatus: null,
          toStatus: 'PENDING',
          actorId: params.buyerId,
          actorRole: params.buyerRole,
          note: null,
          createdAt: now,
        }),
      );
      if (!createdEvent) {
        throw new Error('Failed to record initial order status event');
      }

      return toOrderResponse(order, insertedItems, {
        transitAssessment: quote.lines
          .map((line) => line.transitAssessment)
          .filter((ta): ta is TransitAssessment => ta != null),
      });
    });

    await this.auditService.log({
      actorId: params.buyerId,
      actorRole: params.buyerRole,
      action: 'ORDER_CREATED',
      entityType: 'order',
      entityId: result.id,
      metadata: {
        orderType: params.orderType,
        sellerId: params.sellerId,
        totalAmountKobo: result.totalAmountKobo,
      },
    });

    return result;
  }

  /**
   * List orders visible to the acting user (orders they bought or sold), newest
   * first, with optional `orderType` and `status` filters. Each order includes
   * its item snapshots and NGN totals.
   */
  async listOrders(actorId: string, query: ListOrdersQuery = {}): Promise<OrderResponse[]> {
    const rows = await this.ordersRepository.findOrdersForUser(actorId, query);

    if (rows.length === 0) {
      return [];
    }

    const items = await this.ordersRepository.findOrderItemsByOrderIds(
      rows.map((order) => order.id),
    );
    const itemsByOrderId = groupOrderItemsByOrderId(items);

    return rows.map((order) => toOrderResponse(order, itemsByOrderId.get(order.id) ?? []));
  }

  /**
   * Fetch one order with its items and NGN totals. Only the buyer or seller on
   * the order may read it; unrelated authenticated users get `403`.
   */
  async getOrder(orderId: string, actorId: string): Promise<OrderResponse> {
    const order = await this.ordersRepository.findOrderById(orderId);

    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.buyerId !== actorId && order.sellerId !== actorId) {
      throw new ForbiddenException('Only the order buyer or seller may view this order');
    }

    const items = await this.ordersRepository.findOrderItemsByOrderId(order.id);
    return toOrderResponse(order, items);
  }

  /**
   * Return the chronological status timeline for an order to its buyer, seller
   * or an ADMIN, along with the delivery LGA and estimated transit hours.
   */
  async getOrderTracking(orderId: string, actorId: string): Promise<OrderTrackingResponse> {
    const order = await this.ordersRepository.findOrderById(orderId);
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const actor = await this.ordersRepository.findUserById(actorId);
    if (!actor) {
      throw new UnauthorizedException('Authenticated user not found');
    }
    if (actor.id !== order.buyerId && actor.id !== order.sellerId && actor.role !== 'ADMIN') {
      throw new ForbiddenException(
        'Only the order buyer, seller or an ADMIN may view order tracking',
      );
    }

    const seller = await this.ordersRepository.findUserById(order.sellerId);
    const estimatedTransitHours = getEstimatedTransitHours(
      seller?.lga ?? order.deliveryLga,
      order.deliveryLga,
    );
    const events = await this.ordersRepository.findOrderStatusEventsByOrderId(order.id);

    return toOrderTrackingResponse(order, events, estimatedTransitHours);
  }

  /**
   * Transition a WHOLESALE or RETAIL order status inside one PostgreSQL
   * transaction. Locks the order row (and guards the status update with `WHERE
   * status = current`) so cancel stock restoration and wholesale delivery
   * child-batch spawning happen exactly once. Retail delivery has no child
   * batches: end users never become stock owners.
   */
  async updateStatus(
    orderId: string,
    actorId: string,
    targetStatus: OrderStatus,
    note?: string,
  ): Promise<OrderResponse> {
    let actorRole: UserRole | undefined;
    let previousStatus: OrderStatus | undefined;
    const result = await this.ordersRepository.withTransaction(async (tx) => {
      const order = await tx.lockOrderById(orderId);

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      const actor = await tx.findUserById(actorId);

      if (!actor) {
        throw new UnauthorizedException('Authenticated user not found');
      }
      actorRole = actor.role;

      let transition: ReturnType<typeof resolveOrderStatusTransition>;
      try {
        transition = resolveOrderStatusTransition({
          order,
          actorId: actor.id,
          actorRole: actor.role,
          targetStatus,
        });
      } catch (error) {
        if (error instanceof OrderTransitionError) {
          throw mapTransitionError(error);
        }
        throw error;
      }

      const items = await tx.findOrderItemsByOrderId(order.id);
      const now = new Date();

      const updatedOrder = await tx.updateOrderStatusIfCurrent({
        orderId: order.id,
        currentStatus: order.status,
        nextStatus: transition.nextStatus,
        updatedAt: now,
      });

      if (!updatedOrder) {
        throw new ConflictException('Order status changed concurrently');
      }

      previousStatus = order.status;
      const statusEvent = await tx.insertOrderStatusEvent(
        buildOrderStatusEvent({
          orderId: order.id,
          fromStatus: order.status,
          toStatus: transition.nextStatus,
          actorId: actor.id,
          actorRole: actor.role,
          note: note ?? null,
          createdAt: now,
        }),
      );
      if (!statusEvent) {
        throw new Error('Failed to record order status event');
      }

      if (transition.sideEffect === 'SPAWN_CHILD_BATCHES') {
        if (order.orderType !== 'WHOLESALE') {
          throw new ConflictException('Only wholesale deliveries spawn child batches');
        }

        const distributor = await tx.findUserById(order.buyerId);

        if (!distributor || distributor.role !== 'DISTRIBUTOR') {
          throw new ConflictException('Wholesale buyer is not a DISTRIBUTOR');
        }

        const sourceBatches = await tx.findBatchesByIds(items.map((item) => item.batchId));
        const sourceById = new Map(sourceBatches.map((batch) => [batch.id, batch]));

        const childBatches = items.map((item) => {
          const source = sourceById.get(item.batchId);
          if (!source) {
            throw new NotFoundException(`Batch ${item.batchId} not found`);
          }
          return buildWholesaleChildBatch(
            item,
            {
              ...source,
              storageNeeds: source.storageNeeds as 'AMBIENT' | 'COOL_ROOM' | 'CHILLED' | null,
            } as ChildBatchSource,
            { id: distributor.id, lga: distributor.lga },
            now,
          );
        });

        await tx.insertBatches(childBatches);
      } else if (transition.sideEffect === 'RESTORE_STOCK') {
        for (const item of items) {
          await tx.restoreBatchQuantity(item.batchId, item.quantity, now);
        }
      }

      return toOrderResponse(updatedOrder, items);
    });

    await this.auditService.log({
      actorId,
      actorRole,
      action: 'ORDER_STATUS_CHANGED',
      entityType: 'order',
      entityId: orderId,
      metadata: {
        fromStatus: previousStatus ?? null,
        status: result.status,
        note: note ?? null,
      },
    });

    return result;
  }
}
