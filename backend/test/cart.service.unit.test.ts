import { describe, expect, test } from 'bun:test';
import type {
  AuditLog,
  Batch,
  CartItem,
  Order,
  OrderItem,
  OrderStatusEvent,
} from '../src/db/schema';
import { AuditService, type AuditLogInput } from '../src/audit/audit.service';
import { CartRepository, type CartTransactionScope } from '../src/cart/cart.repository';
import { CartService } from '../src/cart/cart.service';
import type { CartPreviewRow } from '../src/cart/cart.util';

const CUSTOMER_ID = 'seed-user-customer-abak';
const DISTRIBUTOR_ID = 'seed-user-distributor-eket';
const BATCH_ID = '20000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '10000000-0000-4000-8000-000000000001';
const ORDER_ID = '30000000-0000-4000-8000-000000000001';

function makeCheckoutScope(): CartTransactionScope {
  const now = new Date();
  const cartItem: CartItem = {
    id: '50000000-0000-4000-8000-000000000001',
    userId: CUSTOMER_ID,
    batchId: BATCH_ID,
    quantity: 1,
    createdAt: now,
    updatedAt: now,
  };
  const batch: Batch = {
    id: BATCH_ID,
    productId: PRODUCT_ID,
    ownerId: DISTRIBUTOR_ID,
    sourceBatchId: null,
    lga: 'Eket',
    unit: 'bundle',
    quantityAvailable: 4,
    unitPriceKobo: 250_000,
    harvestedAt: new Date(now.getTime() - 3_600_000),
    expiresAt: new Date(now.getTime() + 72 * 3_600_000),
    createdAt: now,
    updatedAt: now,
    isFlagged: false,
    flagReason: null,
    storageNeeds: 'AMBIENT',
    actualStorage: null,
    pickupWindowStart: null,
    pickupWindowEnd: null,
  };
  const previewRow: CartPreviewRow = {
    cartItem,
    batch,
    product: {
      id: PRODUCT_ID,
      name: 'Afang',
      localName: 'Afang',
      category: 'Leafy Vegetables',
      imageUrl: null,
    },
    distributor: {
      id: DISTRIBUTOR_ID,
      name: 'Eket Distributor',
      lga: 'Eket',
      role: 'DISTRIBUTOR',
      isSuspended: false,
      businessName: 'Eket Fresh Depot',
      verificationStatus: 'VERIFIED',
      storageCapacity: 'AMBIENT',
    },
  };
  const order: Order = {
    id: ORDER_ID,
    orderType: 'RETAIL',
    buyerId: CUSTOMER_ID,
    sellerId: DISTRIBUTOR_ID,
    status: 'PENDING',
    paymentMethod: 'MOCK_PAID',
    currency: 'NGN',
    totalAmountKobo: 250_000,
    deliveryLga: 'Abak',
    createdAt: now,
    updatedAt: now,
  };
  const item: OrderItem = {
    id: '40000000-0000-4000-8000-000000000001',
    orderId: ORDER_ID,
    batchId: BATCH_ID,
    quantity: 1,
    unitPriceAtPurchaseKobo: 250_000,
    discountPercentApplied: 0,
  };
  const event: OrderStatusEvent = {
    id: '60000000-0000-4000-8000-000000000001',
    orderId: ORDER_ID,
    fromStatus: null,
    toStatus: 'PENDING',
    actorId: CUSTOMER_ID,
    actorRole: 'CUSTOMER',
    note: null,
    createdAt: now,
  };
  return {
    async lockCartItemsByUserId() {
      return [cartItem];
    },
    async lockBatchesByIds() {
      return [batch];
    },
    async findPreviewRowsByUserId() {
      return [previewRow];
    },
    async decrementBatchQuantity() {
      return batch;
    },
    async insertOrder() {
      return order;
    },
    async insertOrderItems() {
      return [item];
    },
    async insertOrderStatusEvent() {
      return event;
    },
    async deleteCartItemsByIds() {
      return 1;
    },
  };
}

describe('CartService checkout auditing', () => {
  test('writes an ORDER_CREATED audit entry for each checkout order after commit', async () => {
    const auditEntries: AuditLogInput[] = [];
    class RecordingAuditService extends AuditService {
      override async log(input: AuditLogInput): Promise<AuditLog> {
        auditEntries.push(input);
        return {} as AuditLog;
      }
    }
    class CheckoutRepository extends CartRepository {
      override async withTransaction<T>(
        work: (scope: CartTransactionScope) => Promise<T>,
      ): Promise<T> {
        return work(makeCheckoutScope());
      }
    }
    const service = new CartService(new CheckoutRepository(), new RecordingAuditService());

    await service.checkout(CUSTOMER_ID, {
      deliveryLga: 'Abak',
      paymentMethod: 'MOCK_PAID',
      acknowledgeTransitRisk: false,
    });

    expect(auditEntries).toHaveLength(1);
    expect(auditEntries[0]).toMatchObject({
      actorId: CUSTOMER_ID,
      actorRole: 'CUSTOMER',
      action: 'ORDER_CREATED',
      entityType: 'order',
      entityId: ORDER_ID,
      metadata: {
        orderType: 'RETAIL',
        sellerId: DISTRIBUTOR_ID,
        source: 'cart_checkout',
      },
    });
  });
});
