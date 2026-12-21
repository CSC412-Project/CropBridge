import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashPassword as hashBetterAuthPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import type { AkwaIbomLga } from '../common/lgas';
import { closeDatabase, getDb, type Database } from './index';
import { account, batches, products, user, type UserRole } from './schema';

/** Shared password for all seeded demo accounts (documented in backend/README.md). */
export const SEED_DEMO_PASSWORD = 'CropBridge123!';

export const SEED_USER_IDS = {
  farmerUyo: 'seed-user-farmer-uyo',
  farmerIkotEkpene: 'seed-user-farmer-ikot-ekpene',
  distributorEket: 'seed-user-distributor-eket',
  distributorItu: 'seed-user-distributor-itu',
  customerAbak: 'seed-user-customer-abak',
} as const;

export interface DemoUserSeed {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  lga: AkwaIbomLga;
}

/** 2 Farmers, 2 Distributors and 1 Customer across five Akwa Ibom LGAs. */
export const DEMO_USERS: readonly DemoUserSeed[] = [
  {
    id: SEED_USER_IDS.farmerUyo,
    name: 'Emem Bassey',
    email: 'farmer.uyo@cropbridge.test',
    role: 'FARMER',
    lga: 'Uyo',
  },
  {
    id: SEED_USER_IDS.farmerIkotEkpene,
    name: 'Aniekan Udo',
    email: 'farmer.ikot-ekpene@cropbridge.test',
    role: 'FARMER',
    lga: 'Ikot Ekpene',
  },
  {
    id: SEED_USER_IDS.distributorEket,
    name: 'Idongesit Effiong',
    email: 'distributor.eket@cropbridge.test',
    role: 'DISTRIBUTOR',
    lga: 'Eket',
  },
  {
    id: SEED_USER_IDS.distributorItu,
    name: 'Ekaette Akpan',
    email: 'distributor.itu@cropbridge.test',
    role: 'DISTRIBUTOR',
    lga: 'Itu',
  },
  {
    id: SEED_USER_IDS.customerAbak,
    name: 'Blessing Okon',
    email: 'customer.abak@cropbridge.test',
    role: 'CUSTOMER',
    lga: 'Abak',
  },
];

export const SEED_PRODUCT_IDS = {
  afang: '10000000-0000-4000-8000-000000000001',
  atama: '10000000-0000-4000-8000-000000000002',
  editan: '10000000-0000-4000-8000-000000000003',
  cocoyam: '10000000-0000-4000-8000-000000000004',
  waterleaf: '10000000-0000-4000-8000-000000000005',
  ukwa: '10000000-0000-4000-8000-000000000006',
  ugu: '10000000-0000-4000-8000-000000000007',
  uziza: '10000000-0000-4000-8000-000000000008',
  nativePepper: '10000000-0000-4000-8000-000000000009',
  plantain: '10000000-0000-4000-8000-000000000010',
} as const;

export interface DemoProductSeed {
  id: string;
  name: string;
  localName: string;
  category: string;
  imageUrl: string;
  isHeritage: boolean;
  story: string;
  prepGuide: string;
  storageTips: string;
  defaultShelfLifeHours: number;
}

/** 10 crops including 6 Akwa Ibom heritage foods with awareness content. */
export const DEMO_PRODUCTS: readonly DemoProductSeed[] = [
  {
    id: SEED_PRODUCT_IDS.afang,
    name: 'Afang',
    localName: 'Afang',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/afang.jpg',
    isHeritage: true,
    story:
      'Afang is the signature green soup leaf of Ibibio and Efik kitchens in Akwa Ibom. In the olden days it was gathered from the forest and cooked slowly with waterleaf, palm oil, periwinkle and smoked fish for family celebrations.',
    prepGuide:
      'Wash and shred the leaves finely, pound or pulse briefly to soften, then stir into a simmering waterleaf and palm-oil base with periwinkle, fish and assorted meat.',
    storageTips:
      'Wrap in a damp cloth or perforated bag and keep cool or refrigerated. Afang darkens quickly in heat, so use within 2 days.',
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.atama,
    name: 'Atama',
    localName: 'Atama',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/atama.jpg',
    isHeritage: true,
    story:
      'Atama leaves are a cherished Ibibio soup herb traditionally gathered in Akwa Ibom and used to build the deep aroma of Atama soup. Elders prized the leaves for everyday soups and festive pots.',
    prepGuide:
      'Rinse and shred or crush the leaves, then add them to a palm-oil and pepper base with fish or meat and simmer until tender.',
    storageTips:
      'Keep the leaves dry and loosely wrapped in a cool, ventilated place or refrigerate; use within 2 days of harvest.',
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.editan,
    name: 'Editan',
    localName: 'Editan',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/editan.jpg',
    isHeritage: true,
    story:
      'Editan is an indigenous Akwa Ibom leafy green long cooked in Ibibio homes as Editan soup. Its slightly bitter leaf gives a distinctive olden-days taste that pairs naturally with dried fish.',
    prepGuide:
      'Wash the leaves thoroughly, shred or blend coarsely, then boil briefly and add to a seasoned palm-oil stock with dried fish or meat.',
    storageTips:
      'Store wrapped in a damp cloth in a cool place or refrigerator and cook within 2 days for the freshest flavour.',
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.cocoyam,
    name: 'Cocoyam',
    localName: 'Ede',
    category: 'Tubers',
    imageUrl: '/images/products/cocoyam.jpg',
    isHeritage: true,
    story:
      'Cocoyam (ede) is a traditional Akwa Ibom staple tuber grown in family farms and enjoyed boiled, in porridge or in soups. It remains a familiar comfort food at home and at village gatherings.',
    prepGuide:
      'Peel and wash the corms, then boil until tender or grate and steam for porridge; wear gloves if the raw flesh irritates your skin.',
    storageTips:
      'Keep unpeeled corms dry, cool and well-ventilated away from direct sunlight; they store for about 1 week.',
    defaultShelfLifeHours: 168,
  },
  {
    id: SEED_PRODUCT_IDS.waterleaf,
    name: 'Waterleaf',
    localName: 'Ebe',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/waterleaf.jpg',
    isHeritage: true,
    story:
      'Waterleaf is the soft green vegetable that gives Akwa Ibom soups their silky body. It grows quickly around homes and farms, and was a reliable everyday green in Ibibio cooking.',
    prepGuide:
      'Pluck the tender leaves, wash well and drain; add directly to soups or blanch briefly before folding into stews.',
    storageTips:
      'Waterleaf wilts fast. Keep it cool, wrap lightly in a cloth or bag and refrigerate; use within 1 to 2 days.',
    defaultShelfLifeHours: 36,
  },
  {
    id: SEED_PRODUCT_IDS.ukwa,
    name: 'Ukwa',
    localName: 'Ukwa',
    category: 'Fruits & Seeds',
    imageUrl: '/images/products/ukwa.jpg',
    isHeritage: true,
    story:
      'Ukwa is the seed of the African breadfruit tree and a proud Akwa Ibom heritage food. Ukwa soup and roasted breadfruit seeds are old favourites served during harvest and family reunions.',
    prepGuide:
      'Wash the seeds, boil until the husks split, then pound or blend to release the rich pulp for Ukwa soup, or roast for a crunchy snack.',
    storageTips:
      'Store fresh seeds in a cool, airy place or refrigerate in a breathable bag; use within 3 days before the seeds sour.',
    defaultShelfLifeHours: 72,
  },
  {
    id: SEED_PRODUCT_IDS.ugu,
    name: 'Ugu',
    localName: 'Ugu',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/ugu.jpg',
    isHeritage: false,
    story:
      'Ugu (fluted pumpkin leaf) is a popular southern Nigerian green widely sold alongside Akwa Ibom heritage vegetables. Its tender leaves cook quickly and brighten vegetable soups and porridges.',
    prepGuide:
      'Shred the tender leaves, wash thoroughly, and add to soups or stews toward the end of cooking to keep the colour and nutrients.',
    storageTips:
      'Wrap in a damp cloth or perforated plastic bag and refrigerate; consume within 2 days.',
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.uziza,
    name: 'Uziza',
    localName: 'Uziza',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/uziza.jpg',
    isHeritage: false,
    story:
      'Uziza leaves bring a warm, peppery aroma to southern Nigerian soups. Market women often pair them with Ugu and palmoil dishes across the South-South.',
    prepGuide:
      'Rinse and shred the leaves, then add them near the end of cooking to release their fragrance without losing colour.',
    storageTips: 'Keep cool and dry or refrigerated in a breathable container; use within 2 days.',
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.nativePepper,
    name: 'Native Pepper',
    localName: 'Ntuen',
    category: 'Spices & Peppers',
    imageUrl: '/images/products/native-pepper.jpg',
    isHeritage: false,
    story:
      'Small local peppers are the backbone of akwa ibom pepper soups and stews, giving a bright heat and fresh aroma. They are sold in small heaps by local farmers.',
    prepGuide:
      'Rinse and crush or blend with onion and herbs for soups and stews; trim the stems before use.',
    storageTips:
      'Spread in a single layer in a cool, aired place or refrigerate in a perforated bag; use within 5 days.',
    defaultShelfLifeHours: 144,
  },
  {
    id: SEED_PRODUCT_IDS.plantain,
    name: 'Plantain',
    localName: 'Eben',
    category: 'Fruits',
    imageUrl: '/images/products/plantain.jpg',
    isHeritage: false,
    story:
      'Plantain is a versatile staple across Akwa Ibom, eaten boiled, fried or roasted as a side with soups and stews. Bunches from local farms move quickly through neighborhood markets.',
    prepGuide:
      'Peel and slice green or ripe plantain, then boil, fry or roast until golden and tender.',
    storageTips:
      'Keep bunches at room temperature out of direct sunlight and separate from other fruit; use within 3 to 5 days depending on ripeness.',
    defaultShelfLifeHours: 120,
  },
];

export const SEED_BATCH_IDS = {
  freshFarmerWaterleaf: '20000000-0000-4000-8000-000000000001',
  expiringSoonFarmerAfang: '20000000-0000-4000-8000-000000000002',
  expiredFarmerPlantain: '20000000-0000-4000-8000-000000000003',
  traceSourceFarmerCocoyam: '20000000-0000-4000-8000-000000000004',
  traceChildDistributorCocoyam: '20000000-0000-4000-8000-000000000005',
  freshDistributorUkwa: '20000000-0000-4000-8000-000000000006',
} as const;

export interface SeedBatchDefinition {
  id: string;
  productId: string;
  ownerId: string;
  sourceBatchId: string | null;
  lga: AkwaIbomLga;
  unit: string;
  quantityAvailable: number;
  unitPriceKobo: number;
  harvestedAt: Date;
  expiresAt: Date;
}

function hoursFrom(base: Date, hours: number): Date {
  return new Date(base.getTime() + hours * 3_600_000);
}

/**
 * Build demo batches relative to `now` so every seed run includes FRESH,
 * EXPIRING_SOON and EXPIRED stock plus one traced farmer -> distributor chain.
 */
export function buildSeedBatches(now: Date = new Date()): SeedBatchDefinition[] {
  const traceHarvestedAt = hoursFrom(now, -20);
  const traceExpiresAt = hoursFrom(now, 100);

  return [
    {
      id: SEED_BATCH_IDS.freshFarmerWaterleaf,
      productId: SEED_PRODUCT_IDS.waterleaf,
      ownerId: SEED_USER_IDS.farmerUyo,
      sourceBatchId: null,
      lga: 'Uyo',
      unit: 'bunch',
      quantityAvailable: 40,
      unitPriceKobo: 120_000,
      harvestedAt: hoursFrom(now, -12),
      expiresAt: hoursFrom(now, 72),
    },
    {
      id: SEED_BATCH_IDS.expiringSoonFarmerAfang,
      productId: SEED_PRODUCT_IDS.afang,
      ownerId: SEED_USER_IDS.farmerUyo,
      sourceBatchId: null,
      lga: 'Uyo',
      unit: 'bundle',
      quantityAvailable: 25,
      unitPriceKobo: 250_000,
      harvestedAt: hoursFrom(now, -24),
      expiresAt: hoursFrom(now, 18),
    },
    {
      id: SEED_BATCH_IDS.expiredFarmerPlantain,
      productId: SEED_PRODUCT_IDS.plantain,
      ownerId: SEED_USER_IDS.farmerIkotEkpene,
      sourceBatchId: null,
      lga: 'Ikot Ekpene',
      unit: 'bunch',
      quantityAvailable: 15,
      unitPriceKobo: 180_000,
      harvestedAt: hoursFrom(now, -72),
      expiresAt: hoursFrom(now, -6),
    },
    {
      id: SEED_BATCH_IDS.traceSourceFarmerCocoyam,
      productId: SEED_PRODUCT_IDS.cocoyam,
      ownerId: SEED_USER_IDS.farmerIkotEkpene,
      sourceBatchId: null,
      lga: 'Ikot Ekpene',
      unit: 'basket',
      quantityAvailable: 30,
      unitPriceKobo: 450_000,
      harvestedAt: traceHarvestedAt,
      expiresAt: traceExpiresAt,
    },
    {
      id: SEED_BATCH_IDS.traceChildDistributorCocoyam,
      productId: SEED_PRODUCT_IDS.cocoyam,
      ownerId: SEED_USER_IDS.distributorEket,
      sourceBatchId: SEED_BATCH_IDS.traceSourceFarmerCocoyam,
      lga: 'Eket',
      unit: 'basket',
      quantityAvailable: 20,
      unitPriceKobo: 450_000,
      harvestedAt: new Date(traceHarvestedAt.getTime()),
      expiresAt: new Date(traceExpiresAt.getTime()),
    },
    {
      id: SEED_BATCH_IDS.freshDistributorUkwa,
      productId: SEED_PRODUCT_IDS.ukwa,
      ownerId: SEED_USER_IDS.distributorItu,
      sourceBatchId: null,
      lga: 'Itu',
      unit: 'basket',
      quantityAvailable: 18,
      unitPriceKobo: 300_000,
      harvestedAt: hoursFrom(now, -6),
      expiresAt: hoursFrom(now, 60),
    },
  ];
}

export function hashSeedPassword(password: string): Promise<string> {
  return hashBetterAuthPassword(password);
}

export interface SeedOptions {
  now?: Date;
  passwordHash?: (password: string) => Promise<string>;
}

export interface SeedSummary {
  users: number;
  accountsCreated: number;
  products: number;
  batches: number;
}

/**
 * Idempotently seed demo users, Better Auth credential accounts, products and
 * batches. Deterministic IDs and upserts keep repeated runs duplicate-free.
 */
export async function seedDatabase(db: Database, options: SeedOptions = {}): Promise<SeedSummary> {
  const now = options.now ?? new Date();
  const passwordHash = options.passwordHash ?? hashSeedPassword;
  let accountsCreated = 0;

  for (const demo of DEMO_USERS) {
    const existing = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, demo.email))
      .limit(1);

    let userId = existing[0]?.id;
    if (!userId) {
      await db
        .insert(user)
        .values({
          id: demo.id,
          name: demo.name,
          email: demo.email,
          emailVerified: true,
          role: demo.role,
          lga: demo.lga,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      const inserted = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.email, demo.email))
        .limit(1);
      userId = inserted[0]?.id;
      if (!userId) {
        throw new Error(
          `Unable to seed demo user ${demo.email}: seed ID ${demo.id} is already used by another email`,
        );
      }
    }

    await db
      .update(user)
      .set({
        name: demo.name,
        emailVerified: true,
        role: demo.role,
        lga: demo.lga,
        updatedAt: now,
      })
      .where(eq(user.id, userId));

    const credentialAccounts = await db
      .select({ id: account.id, password: account.password })
      .from(account)
      .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
      .limit(1);

    const credentialAccount = credentialAccounts[0];
    if (!credentialAccount) {
      await db.insert(account).values({
        id: `${userId}-credential`,
        accountId: userId,
        providerId: 'credential',
        userId,
        password: await passwordHash(SEED_DEMO_PASSWORD),
        createdAt: now,
        updatedAt: now,
      });
      accountsCreated += 1;
    } else if (!credentialAccount.password) {
      await db
        .update(account)
        .set({
          password: await passwordHash(SEED_DEMO_PASSWORD),
          updatedAt: now,
        })
        .where(eq(account.id, credentialAccount.id));
    }
  }

  for (const product of DEMO_PRODUCTS) {
    await db
      .insert(products)
      .values({
        id: product.id,
        name: product.name,
        localName: product.localName,
        category: product.category,
        imageUrl: product.imageUrl,
        isHeritage: product.isHeritage,
        story: product.story,
        prepGuide: product.prepGuide,
        storageTips: product.storageTips,
        defaultShelfLifeHours: product.defaultShelfLifeHours,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: products.id,
        set: {
          name: product.name,
          localName: product.localName,
          category: product.category,
          imageUrl: product.imageUrl,
          isHeritage: product.isHeritage,
          story: product.story,
          prepGuide: product.prepGuide,
          storageTips: product.storageTips,
          defaultShelfLifeHours: product.defaultShelfLifeHours,
          updatedAt: now,
        },
      });
  }

  const seedBatches = buildSeedBatches(now);
  for (const batch of seedBatches) {
    await db
      .insert(batches)
      .values({
        ...batch,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: batches.id,
        set: {
          productId: batch.productId,
          ownerId: batch.ownerId,
          sourceBatchId: batch.sourceBatchId,
          lga: batch.lga,
          unit: batch.unit,
          quantityAvailable: batch.quantityAvailable,
          unitPriceKobo: batch.unitPriceKobo,
          harvestedAt: batch.harvestedAt,
          expiresAt: batch.expiresAt,
          updatedAt: now,
        },
      });
  }

  return {
    users: DEMO_USERS.length,
    accountsCreated,
    products: DEMO_PRODUCTS.length,
    batches: seedBatches.length,
  };
}

function loadBackendEnv(): void {
  const envPath = resolve(import.meta.dir, '..', '..', '.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

export async function runSeedCli(): Promise<SeedSummary> {
  loadBackendEnv();
  const db = getDb();
  try {
    const summary = await seedDatabase(db);
    console.log(
      `Seed complete: ${summary.users} demo users (${summary.accountsCreated} new login accounts), ${summary.products} products, ${summary.batches} batches.`,
    );
    console.log(`Demo password for all seeded accounts: ${SEED_DEMO_PASSWORD}`);
    return summary;
  } finally {
    await closeDatabase();
  }
}

if (import.meta.main) {
  runSeedCli().catch((error: unknown) => {
    console.error('Database seed failed:', error);
    process.exitCode = 1;
  });
}
