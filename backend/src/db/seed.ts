import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashPassword as hashBetterAuthPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import type { AkwaIbomLga } from '../common/lgas';
import { closeDatabase, getDb, type Database } from './index';
import {
  account,
  auditLogs,
  batchTemperatureLogs,
  batches,
  distributorProfiles,
  farmerProfiles,
  orderItems,
  orderStatusEvents,
  orders,
  products,
  quotes,
  user,
  type OrderStatus,
  type OrderType,
  type PaymentMethod,
  type UserRole,
} from './schema';

export type StorageLevel = 'AMBIENT' | 'COOL_ROOM' | 'CHILLED';
export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';
export type SeasonType = 'dry' | 'rainy' | 'year_round';

/** Shared password for all seeded demo accounts (documented in backend/README.md). */
export const SEED_DEMO_PASSWORD = 'CropBridge123!';

export const SEED_USER_IDS = {
  adminUyo: 'seed-user-admin-uyo',
  farmerUyo: 'seed-user-farmer-uyo',
  farmerIkotEkpene: 'seed-user-farmer-ikot-ekpene',
  farmerPendingEtinan: 'seed-user-farmer-etinan',
  distributorEket: 'seed-user-distributor-eket',
  distributorItu: 'seed-user-distributor-itu',
  distributorPendingOron: 'seed-user-distributor-oron',
  customerAbak: 'seed-user-customer-abak',
} as const;

export interface DemoUserSeed {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  lga: AkwaIbomLga;
}

/**
 * 1 Admin, 3 Farmers (2 verified, 1 pending), 3 Distributors (2 verified, 1 pending)
 * and 1 Customer across Akwa Ibom LGAs.
 */
export const DEMO_USERS: readonly DemoUserSeed[] = [
  {
    id: SEED_USER_IDS.adminUyo,
    name: 'Nsikan Etuk',
    email: 'admin.uyo@cropbridge.test',
    role: 'ADMIN',
    lga: 'Uyo',
  },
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
    id: SEED_USER_IDS.farmerPendingEtinan,
    name: 'Unyime Akpabio',
    email: 'farmer.etinan@cropbridge.test',
    role: 'FARMER',
    lga: 'Etinan',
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
    id: SEED_USER_IDS.distributorPendingOron,
    name: 'Eno Umoh',
    email: 'distributor.oron@cropbridge.test',
    role: 'DISTRIBUTOR',
    lga: 'Oron',
  },
  {
    id: SEED_USER_IDS.customerAbak,
    name: 'Blessing Okon',
    email: 'customer.abak@cropbridge.test',
    role: 'CUSTOMER',
    lga: 'Abak',
  },
];

export interface DemoFarmerProfileSeed {
  userId: string;
  farmName: string;
  phone: string;
  farmAddress: string;
  storageAvailable: StorageLevel;
  primaryCrops: string[];
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  verifiedBy: string | null;
  onboardingCompleted: boolean;
}

/** 2 VERIFIED farmers and 1 PENDING farmer for moderation demos. */
export const DEMO_FARMER_PROFILES: readonly DemoFarmerProfileSeed[] = [
  {
    userId: SEED_USER_IDS.farmerUyo,
    farmName: 'Ibibio Greens Cooperative',
    phone: '+2348031001001',
    farmAddress: 'Plot 14 Shelter Afrique Extension, Uyo',
    storageAvailable: 'COOL_ROOM',
    primaryCrops: ['Afang', 'Waterleaf', 'Ugu'],
    verificationStatus: 'VERIFIED',
    verificationNotes: 'Site visit completed and cool room verified.',
    verifiedBy: SEED_USER_IDS.adminUyo,
    onboardingCompleted: true,
  },
  {
    userId: SEED_USER_IDS.farmerIkotEkpene,
    farmName: 'Raffia City Farms',
    phone: '+2348031001002',
    farmAddress: 'Km 4 Ikot Ekpene-Aba Road, Ikot Ekpene',
    storageAvailable: 'AMBIENT',
    primaryCrops: ['Cocoyam', 'Plantain', 'Native Pepper'],
    verificationStatus: 'VERIFIED',
    verificationNotes: 'Farm documentation and ventilated barn approved.',
    verifiedBy: SEED_USER_IDS.adminUyo,
    onboardingCompleted: true,
  },
  {
    userId: SEED_USER_IDS.farmerPendingEtinan,
    farmName: 'Etinan Heritage Plots',
    phone: '+2348031001003',
    farmAddress: '12 Uyo Road, Etinan',
    storageAvailable: 'AMBIENT',
    primaryCrops: ['Atama', 'Editan'],
    verificationStatus: 'PENDING',
    verificationNotes: null,
    verifiedBy: null,
    onboardingCompleted: true,
  },
];

export interface DemoDistributorProfileSeed {
  userId: string;
  businessName: string;
  phone: string;
  warehouseAddress: string;
  coverageLgas: AkwaIbomLga[];
  storageCapacity: StorageLevel;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  verifiedBy: string | null;
  onboardingCompleted: boolean;
}

/** 2 VERIFIED distributors (with coverage LGAs) and 1 PENDING distributor. */
export const DEMO_DISTRIBUTOR_PROFILES: readonly DemoDistributorProfileSeed[] = [
  {
    userId: SEED_USER_IDS.distributorEket,
    businessName: 'Eket Fresh Hub Ltd',
    phone: '+2348032002001',
    warehouseAddress: '28 Marina Road, Eket',
    coverageLgas: ['Eket', 'Esit Eket', 'Ibeno', 'Onna', 'Uyo'],
    storageCapacity: 'COOL_ROOM',
    verificationStatus: 'VERIFIED',
    verificationNotes: 'Cold storage capacity and delivery fleet verified.',
    verifiedBy: SEED_USER_IDS.adminUyo,
    onboardingCompleted: true,
  },
  {
    userId: SEED_USER_IDS.distributorItu,
    businessName: 'Cross River Basin Foods',
    phone: '+2348032002002',
    warehouseAddress: '7 Calabar-Itu Highway, Itu',
    coverageLgas: ['Itu', 'Ibiono Ibom', 'Uyo', 'Uruan', 'Abak'],
    storageCapacity: 'CHILLED',
    verificationStatus: 'VERIFIED',
    verificationNotes: 'Chilled warehouse inspected and certified.',
    verifiedBy: SEED_USER_IDS.adminUyo,
    onboardingCompleted: true,
  },
  {
    userId: SEED_USER_IDS.distributorPendingOron,
    businessName: 'Oron Coast Produce Dispatch',
    phone: '+2348032002003',
    warehouseAddress: '19 Oron Beach Road, Oron',
    coverageLgas: ['Oron', 'Mbo', 'Okobo', 'Udung Uko'],
    storageCapacity: 'AMBIENT',
    verificationStatus: 'PENDING',
    verificationNotes: null,
    verifiedBy: null,
    onboardingCompleted: true,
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
  imageAlt: string;
  isHeritage: boolean;
  story: string;
  prepGuide: string;
  storageTips: string;
  nutritionalNotes: string;
  culinaryUses: string;
  peakSeasons: number[];
  seasonType: SeasonType;
  sourcingNotes: string;
  safeTempMinC: number;
  safeTempMaxC: number;
  defaultShelfLifeHours: number;
}

/** 10 crops including 6 Akwa Ibom heritage foods with rich archive & cold-chain metadata. */
export const DEMO_PRODUCTS: readonly DemoProductSeed[] = [
  {
    id: SEED_PRODUCT_IDS.afang,
    name: 'Afang',
    localName: 'Afang',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/afang.jpg',
    imageAlt: 'Freshly harvested bundles of dark green Afang leaves from Akwa Ibom',
    isHeritage: true,
    story:
      'Afang is the signature green soup leaf of Ibibio and Efik kitchens in Akwa Ibom. In the olden days it was gathered from the forest and cooked slowly with waterleaf, palm oil, periwinkle and smoked fish for family celebrations.',
    prepGuide:
      'Wash and shred the leaves finely, pound or pulse briefly to soften, then stir into a simmering waterleaf and palm-oil base with periwinkle, fish and assorted meat.',
    storageTips:
      'Wrap in a damp cloth or perforated bag and keep cool or refrigerated. Afang darkens quickly in heat, so use within 2 days.',
    nutritionalNotes:
      'Rich in dietary fibre, plant protein, iron, calcium and vitamins A and C, supporting digestive health and immunity.',
    culinaryUses:
      'Essential leaf for traditional Afang soup paired with pounded yam, garri, fufu or semovita.',
    peakSeasons: [4, 5, 6, 7, 8, 9, 10],
    seasonType: 'year_round',
    sourcingNotes:
      'Harvested early morning by smallholder forest-edge farms across Uyo, Ibiono Ibom and Etinan.',
    safeTempMinC: 4,
    safeTempMaxC: 12,
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.atama,
    name: 'Atama',
    localName: 'Atama',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/atama.jpg',
    imageAlt: 'Aromatic green Atama soup leaves tied in market bundles',
    isHeritage: true,
    story:
      'Atama leaves are a cherished Ibibio soup herb traditionally gathered in Akwa Ibom and used to build the deep aroma of Atama soup. Elders prized the leaves for everyday soups and festive pots.',
    prepGuide:
      'Rinse and shred or crush the leaves, then add them to a palm-oil and pepper base with fish or meat and simmer until tender.',
    storageTips:
      'Keep the leaves dry and loosely wrapped in a cool, ventilated place or refrigerate; use within 2 days of harvest.',
    nutritionalNotes:
      'Contains essential oils, antioxidants, vitamin K and trace minerals known to aid digestion.',
    culinaryUses:
      'Defines the signature woody aroma of Atama soup (Abak Atama) cooked with palm fruit concentrate and smoked fish.',
    peakSeasons: [5, 6, 7, 8, 9, 10],
    seasonType: 'rainy',
    sourcingNotes:
      'Commonly sourced from homestead gardens in Etinan, Nsit Ibom and Ikot Ekpene during the rains.',
    safeTempMinC: 6,
    safeTempMaxC: 14,
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.editan,
    name: 'Editan',
    localName: 'Editan',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/editan.jpg',
    imageAlt: 'Broad dark green Editan leaves prepared for Akwa Ibom soup',
    isHeritage: true,
    story:
      'Editan is an indigenous Akwa Ibom leafy green long cooked in Ibibio homes as Editan soup. Its slightly bitter leaf gives a distinctive olden-days taste that pairs naturally with dried fish.',
    prepGuide:
      'Wash the leaves thoroughly, shred or blend coarsely, then boil briefly and add to a seasoned palm-oil stock with dried fish or meat.',
    storageTips:
      'Store wrapped in a damp cloth in a cool place or refrigerator and cook within 2 days for the freshest flavour.',
    nutritionalNotes:
      'High in bitter phytochemicals, iron, folate and dietary fibre traditionally valued for vitality.',
    culinaryUses:
      'Blanched to tame bitterness and simmered into Editan soup with periwinkle, crayfish and palm oil.',
    peakSeasons: [4, 5, 6, 7, 8, 9, 10, 11],
    seasonType: 'rainy',
    sourcingNotes: 'Cultivated around compounds and damp valleys in Etinan, Nsit Ubium and Uyo.',
    safeTempMinC: 6,
    safeTempMaxC: 14,
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.cocoyam,
    name: 'Cocoyam',
    localName: 'Ede',
    category: 'Tubers',
    imageUrl: '/images/products/cocoyam.jpg',
    imageAlt: 'Earthy freshly dug Akwa Ibom cocoyam corms in a woven basket',
    isHeritage: true,
    story:
      'Cocoyam (ede) is a traditional Akwa Ibom staple tuber grown in family farms and enjoyed boiled, in porridge or in soups. It remains a familiar comfort food at home and at village gatherings.',
    prepGuide:
      'Peel and wash the corms, then boil until tender or grate and steam for porridge; wear gloves if the raw flesh irritates your skin.',
    storageTips:
      'Keep unpeeled corms dry, cool and well-ventilated away from direct sunlight; they store for about 1 week.',
    nutritionalNotes:
      'Good source of complex carbohydrates, potassium, vitamin B6 and gut-friendly resistant starch.',
    culinaryUses:
      'Used to thicken traditional soups like Ofe Onugbu and boiled or steamed for Ekpang Nkukwo.',
    peakSeasons: [9, 10, 11, 12, 1, 2],
    seasonType: 'dry',
    sourcingNotes:
      'Supplied in woven baskets from upland farms around Ikot Ekpene, Essien Udim and Abak.',
    safeTempMinC: 15,
    safeTempMaxC: 28,
    defaultShelfLifeHours: 168,
  },
  {
    id: SEED_PRODUCT_IDS.waterleaf,
    name: 'Waterleaf',
    localName: 'Ebe',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/waterleaf.jpg',
    imageAlt: 'Tender bright green Waterleaf bunches glistening after morning harvest',
    isHeritage: true,
    story:
      'Waterleaf is the soft green vegetable that gives Akwa Ibom soups their silky body. It grows quickly around homes and farms, and was a reliable everyday green in Ibibio cooking.',
    prepGuide:
      'Pluck the tender leaves, wash well and drain; add directly to soups or blanch briefly before folding into stews.',
    storageTips:
      'Waterleaf wilts fast. Keep it cool, wrap lightly in a cloth or bag and refrigerate; use within 1 to 2 days.',
    nutritionalNotes:
      'Packed with water content, omega-3 fatty acids, vitamin C, beta-carotene and soluble fibre.',
    culinaryUses:
      'Essential base for Afang and Edikang Ikong soups, and lightly wilted in tomato stews.',
    peakSeasons: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    seasonType: 'year_round',
    sourcingNotes: 'Cut daily from irrigated peri-urban plots in Uyo, Ibesikpo Asutan and Uruan.',
    safeTempMinC: 8,
    safeTempMaxC: 15,
    defaultShelfLifeHours: 36,
  },
  {
    id: SEED_PRODUCT_IDS.ukwa,
    name: 'Ukwa',
    localName: 'Ukwa',
    category: 'Fruits & Seeds',
    imageUrl: '/images/products/ukwa.jpg',
    imageAlt: 'Fresh African breadfruit Ukwa seeds ready for cooking or roasting',
    isHeritage: true,
    story:
      'Ukwa is the seed of the African breadfruit tree and a proud Akwa Ibom heritage food. Ukwa soup and roasted breadfruit seeds are old favourites served during harvest and family reunions.',
    prepGuide:
      'Wash the seeds, boil until the husks split, then pound or blend to release the rich pulp for Ukwa soup, or roast for a crunchy snack.',
    storageTips:
      'Store fresh seeds in a cool, airy place or refrigerate in a breathable bag; use within 3 days before the seeds sour.',
    nutritionalNotes:
      'Dense in plant protein, healthy fats, magnesium and B vitamins, making it an energy-rich heritage staple.',
    culinaryUses:
      'Simmered into creamy Ukwa porridge with palm oil and scent leaf, or roasted with palm kernel.',
    peakSeasons: [11, 12, 1, 2, 3],
    seasonType: 'dry',
    sourcingNotes:
      'Collected from mature compound trees in Itu, Ibiono Ibom and Ikono during dry-season fruiting.',
    safeTempMinC: 12,
    safeTempMaxC: 24,
    defaultShelfLifeHours: 72,
  },
  {
    id: SEED_PRODUCT_IDS.ugu,
    name: 'Ugu',
    localName: 'Ugu',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/ugu.jpg',
    imageAlt: 'Fresh broad green Ugu fluted pumpkin leaves in market bunches',
    isHeritage: false,
    story:
      'Ugu (fluted pumpkin leaf) is a popular southern Nigerian green widely sold alongside Akwa Ibom heritage vegetables. Its tender leaves cook quickly and brighten vegetable soups and porridges.',
    prepGuide:
      'Shred the tender leaves, wash thoroughly, and add to soups or stews toward the end of cooking to keep the colour and nutrients.',
    storageTips:
      'Wrap in a damp cloth or perforated plastic bag and refrigerate; consume within 2 days.',
    nutritionalNotes:
      'Excellent source of iron, folic acid, vitamin A, vitamin C and antioxidant chlorophyll.',
    culinaryUses:
      'Used in Edikang Ikong, Egusi soup, yam porridge and quick green vegetable sauces.',
    peakSeasons: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    seasonType: 'year_round',
    sourcingNotes: 'Grown across smallholder market gardens in Uyo, Abak and Eket year-round.',
    safeTempMinC: 6,
    safeTempMaxC: 14,
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.uziza,
    name: 'Uziza',
    localName: 'Uziza',
    category: 'Leafy Vegetables',
    imageUrl: '/images/products/uziza.jpg',
    imageAlt: 'Fresh peppery Uziza leaves stacked in aromatic bundles',
    isHeritage: false,
    story:
      'Uziza leaves bring a warm, peppery aroma to southern Nigerian soups. Market women often pair them with Ugu and palm-oil dishes across the South-South.',
    prepGuide:
      'Rinse and shred the leaves, then add them near the end of cooking to release their fragrance without losing colour.',
    storageTips: 'Keep cool and dry or refrigerated in a breathable container; use within 2 days.',
    nutritionalNotes:
      'Contains piperine compounds, vitamin A, calcium and iron supporting warmth and digestion.',
    culinaryUses:
      'Adds signature spice to fisherman soup, pepper soup, Ogbono and roasted yam sauces.',
    peakSeasons: [4, 5, 6, 7, 8, 9, 10],
    seasonType: 'rainy',
    sourcingNotes: 'Gathered along shaded riverine farms in Itu, Oruk Anam and Mkpat Enin.',
    safeTempMinC: 8,
    safeTempMaxC: 15,
    defaultShelfLifeHours: 48,
  },
  {
    id: SEED_PRODUCT_IDS.nativePepper,
    name: 'Native Pepper',
    localName: 'Ntuen',
    category: 'Spices & Peppers',
    imageUrl: '/images/products/native-pepper.jpg',
    imageAlt: 'Bright red and yellow Akwa Ibom native peppers piled in a small basket',
    isHeritage: false,
    story:
      'Small local peppers are the backbone of Akwa Ibom pepper soups and stews, giving a bright heat and fresh aroma. They are sold in small heaps by local farmers.',
    prepGuide:
      'Rinse and crush or blend with onion and herbs for soups and stews; trim the stems before use.',
    storageTips:
      'Spread in a single layer in a cool, aired place or refrigerate in a perforated bag; use within 5 days.',
    nutritionalNotes:
      'Rich in capsaicin, vitamin C and beta-carotene with natural antimicrobial properties.',
    culinaryUses:
      'Ground fresh for Afia Efere, fisherman soup, roasted fish marinade and tomato stews.',
    peakSeasons: [10, 11, 12, 1, 2, 3],
    seasonType: 'dry',
    sourcingNotes: 'Picked dry-ripe by cooperative farmers in Ikot Ekpene, Obot Akara and Ikono.',
    safeTempMinC: 12,
    safeTempMaxC: 25,
    defaultShelfLifeHours: 144,
  },
  {
    id: SEED_PRODUCT_IDS.plantain,
    name: 'Plantain',
    localName: 'Eben',
    category: 'Fruits',
    imageUrl: '/images/products/plantain.jpg',
    imageAlt: 'Fresh green and yellowing bunches of Akwa Ibom farm plantain',
    isHeritage: false,
    story:
      'Plantain is a versatile staple across Akwa Ibom, eaten boiled, fried or roasted as a side with soups and stews. Bunches from local farms move quickly through neighborhood markets.',
    prepGuide:
      'Peel and slice green or ripe plantain, then boil, fry or roast until golden and tender.',
    storageTips:
      'Keep bunches at room temperature out of direct sunlight and separate from other fruit; use within 3 to 5 days depending on ripeness.',
    nutritionalNotes:
      'High in potassium, vitamin A, vitamin C and dietary fibre providing steady energy.',
    culinaryUses:
      'Served as boiled unripe plantain with soup, roasted bole, fried dodo or pounded into plantain flour.',
    peakSeasons: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    seasonType: 'year_round',
    sourcingNotes: 'Harvested weekly from plantain groves in Ikot Ekpene, Abak and Mkpat Enin.',
    safeTempMinC: 15,
    safeTempMaxC: 28,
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
  storageNeeds: StorageLevel;
  actualStorage: StorageLevel;
  pickupWindowStart: Date;
  pickupWindowEnd: Date;
}

export const SEED_ORDER_IDS = {
  deliveredWholesaleCocoyam: '30000000-0000-4000-8000-000000000001',
  confirmedRetailUkwa: '30000000-0000-4000-8000-000000000002',
} as const;

export const SEED_ORDER_ITEM_IDS = {
  wholesaleCocoyamItem: '31000000-0000-4000-8000-000000000001',
  retailUkwaItem: '31000000-0000-4000-8000-000000000002',
} as const;

export const SEED_ORDER_EVENT_IDS = {
  wholesalePending: '32000000-0000-4000-8000-000000000001',
  wholesaleConfirmed: '32000000-0000-4000-8000-000000000002',
  wholesaleDelivered: '32000000-0000-4000-8000-000000000003',
  retailPending: '32000000-0000-4000-8000-000000000004',
  retailConfirmed: '32000000-0000-4000-8000-000000000005',
} as const;

export const SEED_QUOTE_IDS = {
  openAfangQuote: '40000000-0000-4000-8000-000000000001',
  acceptedWaterleafQuote: '40000000-0000-4000-8000-000000000002',
} as const;

export const SEED_TEMP_LOG_IDS = {
  safeWaterleafLog: '50000000-0000-4000-8000-000000000001',
  breachedAfangLog: '50000000-0000-4000-8000-000000000002',
} as const;

export const SEED_AUDIT_LOG_IDS = {
  farmerUyoVerified: '60000000-0000-4000-8000-000000000001',
  distributorEketVerified: '60000000-0000-4000-8000-000000000002',
  afangTempBreach: '60000000-0000-4000-8000-000000000003',
  cocoyamOrderDelivered: '60000000-0000-4000-8000-000000000004',
} as const;

export interface SeedOrderDefinition {
  id: string;
  orderType: OrderType;
  buyerId: string;
  sellerId: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod | null;
  currency: 'NGN';
  totalAmountKobo: number;
  deliveryLga: AkwaIbomLga;
  createdAt: Date;
  updatedAt: Date;
  item: {
    id: string;
    batchId: string;
    quantity: number;
    unitPriceAtPurchaseKobo: number;
    discountPercentApplied: number;
  };
  events: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    actorId: string;
    actorRole: UserRole;
    note: string;
    createdAt: Date;
  }>;
}

export interface SeedQuoteDefinition {
  id: string;
  batchId: string;
  productId: string;
  distributorId: string;
  farmerId: string;
  quantity: number;
  offeredUnitPriceKobo: number;
  counterUnitPriceKobo: number | null;
  status: 'OPEN' | 'ACCEPTED';
  message: string;
  farmerNote: string | null;
  expiresAt: Date;
}

export interface SeedTempLogDefinition {
  id: string;
  batchId: string;
  recordedBy: string;
  recordedTempC: number;
  storageCondition: StorageLevel;
  temperatureBreach: boolean;
  note: string;
  recordedAt: Date;
}

export interface SeedAuditLogDefinition {
  id: string;
  actorId: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

function hoursFrom(base: Date, hours: number): Date {
  return new Date(base.getTime() + hours * 3_600_000);
}

/**
 * Build demo batches relative to `now` so every seed run includes FRESH,
 * EXPIRING_SOON and EXPIRED stock plus one traced farmer -> distributor chain,
 * complete with storage requirements and pickup windows.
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
      storageNeeds: 'COOL_ROOM',
      actualStorage: 'COOL_ROOM',
      pickupWindowStart: hoursFrom(now, 2),
      pickupWindowEnd: hoursFrom(now, 24),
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
      storageNeeds: 'COOL_ROOM',
      actualStorage: 'AMBIENT',
      pickupWindowStart: hoursFrom(now, 1),
      pickupWindowEnd: hoursFrom(now, 12),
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
      storageNeeds: 'AMBIENT',
      actualStorage: 'AMBIENT',
      pickupWindowStart: hoursFrom(now, -48),
      pickupWindowEnd: hoursFrom(now, -24),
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
      storageNeeds: 'AMBIENT',
      actualStorage: 'AMBIENT',
      pickupWindowStart: hoursFrom(now, -16),
      pickupWindowEnd: hoursFrom(now, 48),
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
      storageNeeds: 'AMBIENT',
      actualStorage: 'COOL_ROOM',
      pickupWindowStart: hoursFrom(now, 2),
      pickupWindowEnd: hoursFrom(now, 48),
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
      storageNeeds: 'CHILLED',
      actualStorage: 'CHILLED',
      pickupWindowStart: hoursFrom(now, 2),
      pickupWindowEnd: hoursFrom(now, 36),
    },
  ];
}

export function buildSeedOrders(now: Date = new Date()): SeedOrderDefinition[] {
  return [
    {
      id: SEED_ORDER_IDS.deliveredWholesaleCocoyam,
      orderType: 'WHOLESALE',
      buyerId: SEED_USER_IDS.distributorEket,
      sellerId: SEED_USER_IDS.farmerIkotEkpene,
      status: 'DELIVERED',
      paymentMethod: null,
      currency: 'NGN',
      totalAmountKobo: 9_000_000,
      deliveryLga: 'Eket',
      createdAt: hoursFrom(now, -18),
      updatedAt: hoursFrom(now, -10),
      item: {
        id: SEED_ORDER_ITEM_IDS.wholesaleCocoyamItem,
        batchId: SEED_BATCH_IDS.traceSourceFarmerCocoyam,
        quantity: 20,
        unitPriceAtPurchaseKobo: 450_000,
        discountPercentApplied: 0,
      },
      events: [
        {
          id: SEED_ORDER_EVENT_IDS.wholesalePending,
          fromStatus: null,
          toStatus: 'PENDING',
          actorId: SEED_USER_IDS.distributorEket,
          actorRole: 'DISTRIBUTOR',
          note: 'Wholesale cocoyam order placed for Eket retail stock.',
          createdAt: hoursFrom(now, -18),
        },
        {
          id: SEED_ORDER_EVENT_IDS.wholesaleConfirmed,
          fromStatus: 'PENDING',
          toStatus: 'CONFIRMED',
          actorId: SEED_USER_IDS.farmerIkotEkpene,
          actorRole: 'FARMER',
          note: '20 baskets packed and staged for dispatch from Ikot Ekpene.',
          createdAt: hoursFrom(now, -15),
        },
        {
          id: SEED_ORDER_EVENT_IDS.wholesaleDelivered,
          fromStatus: 'CONFIRMED',
          toStatus: 'DELIVERED',
          actorId: SEED_USER_IDS.farmerIkotEkpene,
          actorRole: 'FARMER',
          note: 'Delivered to Eket Fresh Hub; child batch created preserving original shelf life.',
          createdAt: hoursFrom(now, -10),
        },
      ],
    },
    {
      id: SEED_ORDER_IDS.confirmedRetailUkwa,
      orderType: 'RETAIL',
      buyerId: SEED_USER_IDS.customerAbak,
      sellerId: SEED_USER_IDS.distributorItu,
      status: 'CONFIRMED',
      paymentMethod: 'PAY_ON_DELIVERY',
      currency: 'NGN',
      totalAmountKobo: 600_000,
      deliveryLga: 'Abak',
      createdAt: hoursFrom(now, -4),
      updatedAt: hoursFrom(now, -2),
      item: {
        id: SEED_ORDER_ITEM_IDS.retailUkwaItem,
        batchId: SEED_BATCH_IDS.freshDistributorUkwa,
        quantity: 2,
        unitPriceAtPurchaseKobo: 300_000,
        discountPercentApplied: 0,
      },
      events: [
        {
          id: SEED_ORDER_EVENT_IDS.retailPending,
          fromStatus: null,
          toStatus: 'PENDING',
          actorId: SEED_USER_IDS.customerAbak,
          actorRole: 'CUSTOMER',
          note: 'Retail order placed with pay on delivery.',
          createdAt: hoursFrom(now, -4),
        },
        {
          id: SEED_ORDER_EVENT_IDS.retailConfirmed,
          fromStatus: 'PENDING',
          toStatus: 'CONFIRMED',
          actorId: SEED_USER_IDS.distributorItu,
          actorRole: 'DISTRIBUTOR',
          note: 'Order confirmed at Itu chilled hub for Abak dispatch.',
          createdAt: hoursFrom(now, -2),
        },
      ],
    },
  ];
}

export function buildSeedQuotes(now: Date = new Date()): SeedQuoteDefinition[] {
  return [
    {
      id: SEED_QUOTE_IDS.openAfangQuote,
      batchId: SEED_BATCH_IDS.expiringSoonFarmerAfang,
      productId: SEED_PRODUCT_IDS.afang,
      distributorId: SEED_USER_IDS.distributorEket,
      farmerId: SEED_USER_IDS.farmerUyo,
      quantity: 10,
      offeredUnitPriceKobo: 210_000,
      counterUnitPriceKobo: null,
      status: 'OPEN',
      message: 'Can pick up 10 bundles from Uyo today before evening market.',
      farmerNote: null,
      expiresAt: hoursFrom(now, 12),
    },
    {
      id: SEED_QUOTE_IDS.acceptedWaterleafQuote,
      batchId: SEED_BATCH_IDS.freshFarmerWaterleaf,
      productId: SEED_PRODUCT_IDS.waterleaf,
      distributorId: SEED_USER_IDS.distributorItu,
      farmerId: SEED_USER_IDS.farmerUyo,
      quantity: 15,
      offeredUnitPriceKobo: 110_000,
      counterUnitPriceKobo: null,
      status: 'ACCEPTED',
      message: 'Requesting 15 bunches for Itu weekend retail route.',
      farmerNote: 'Accepted — ready inside the scheduled pickup window.',
      expiresAt: hoursFrom(now, 48),
    },
  ];
}

export function buildSeedTemperatureLogs(now: Date = new Date()): SeedTempLogDefinition[] {
  return [
    {
      id: SEED_TEMP_LOG_IDS.safeWaterleafLog,
      batchId: SEED_BATCH_IDS.freshFarmerWaterleaf,
      recordedBy: SEED_USER_IDS.farmerUyo,
      recordedTempC: 11.5,
      storageCondition: 'COOL_ROOM',
      temperatureBreach: false,
      note: 'Morning cool-room inspection within safe 8-15°C range.',
      recordedAt: hoursFrom(now, -4),
    },
    {
      id: SEED_TEMP_LOG_IDS.breachedAfangLog,
      batchId: SEED_BATCH_IDS.expiringSoonFarmerAfang,
      recordedBy: SEED_USER_IDS.farmerUyo,
      recordedTempC: 24.5,
      storageCondition: 'AMBIENT',
      temperatureBreach: true,
      note: 'Temporary cooling outage during midday heat; exceeded 12°C safe maximum.',
      recordedAt: hoursFrom(now, -2),
    },
  ];
}

export function buildSeedAuditLogs(now: Date = new Date()): SeedAuditLogDefinition[] {
  return [
    {
      id: SEED_AUDIT_LOG_IDS.farmerUyoVerified,
      actorId: SEED_USER_IDS.adminUyo,
      actorRole: 'ADMIN',
      action: 'FARMER_VERIFIED',
      entityType: 'farmer_profile',
      entityId: SEED_USER_IDS.farmerUyo,
      metadata: {
        status: 'VERIFIED',
        farmName: 'Ibibio Greens Cooperative',
        source: 'seed',
      },
      createdAt: hoursFrom(now, -72),
    },
    {
      id: SEED_AUDIT_LOG_IDS.distributorEketVerified,
      actorId: SEED_USER_IDS.adminUyo,
      actorRole: 'ADMIN',
      action: 'DISTRIBUTOR_VERIFIED',
      entityType: 'distributor_profile',
      entityId: SEED_USER_IDS.distributorEket,
      metadata: {
        status: 'VERIFIED',
        businessName: 'Eket Fresh Hub Ltd',
        source: 'seed',
      },
      createdAt: hoursFrom(now, -68),
    },
    {
      id: SEED_AUDIT_LOG_IDS.cocoyamOrderDelivered,
      actorId: SEED_USER_IDS.farmerIkotEkpene,
      actorRole: 'FARMER',
      action: 'ORDER_STATUS_UPDATED',
      entityType: 'order',
      entityId: SEED_ORDER_IDS.deliveredWholesaleCocoyam,
      metadata: {
        fromStatus: 'CONFIRMED',
        toStatus: 'DELIVERED',
        childBatchId: SEED_BATCH_IDS.traceChildDistributorCocoyam,
        source: 'seed',
      },
      createdAt: hoursFrom(now, -10),
    },
    {
      id: SEED_AUDIT_LOG_IDS.afangTempBreach,
      actorId: SEED_USER_IDS.farmerUyo,
      actorRole: 'FARMER',
      action: 'TEMP_BREACH_LOGGED',
      entityType: 'batch',
      entityId: SEED_BATCH_IDS.expiringSoonFarmerAfang,
      metadata: {
        temperatureLogId: SEED_TEMP_LOG_IDS.breachedAfangLog,
        recordedTempC: 24.5,
        safeTempMaxC: 12,
        source: 'seed',
      },
      createdAt: hoursFrom(now, -2),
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
  farmerProfiles: number;
  distributorProfiles: number;
  products: number;
  batches: number;
  orders: number;
  orderStatusEvents: number;
  quotes: number;
  temperatureLogs: number;
  auditLogs: number;
}

/**
 * Idempotently seed demo users (incl. ADMIN), farmer/distributor profiles,
 * enriched products, batches, wholesale/retail orders + timelines, quotes,
 * cold-chain temperature logs, and starter audit logs.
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
        isSuspended: false,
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

  for (const profile of DEMO_FARMER_PROFILES) {
    const verifiedAt = profile.verificationStatus === 'VERIFIED' ? now : null;
    await db
      .insert(farmerProfiles)
      .values({
        ...profile,
        verifiedAt,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: farmerProfiles.userId,
        set: {
          farmName: profile.farmName,
          phone: profile.phone,
          farmAddress: profile.farmAddress,
          storageAvailable: profile.storageAvailable,
          primaryCrops: profile.primaryCrops,
          verificationStatus: profile.verificationStatus,
          verificationNotes: profile.verificationNotes,
          verifiedAt,
          verifiedBy: profile.verifiedBy,
          onboardingCompleted: profile.onboardingCompleted,
          updatedAt: now,
        },
      });
  }

  for (const profile of DEMO_DISTRIBUTOR_PROFILES) {
    const verifiedAt = profile.verificationStatus === 'VERIFIED' ? now : null;
    await db
      .insert(distributorProfiles)
      .values({
        ...profile,
        verifiedAt,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: distributorProfiles.userId,
        set: {
          businessName: profile.businessName,
          phone: profile.phone,
          warehouseAddress: profile.warehouseAddress,
          coverageLgas: profile.coverageLgas,
          storageCapacity: profile.storageCapacity,
          verificationStatus: profile.verificationStatus,
          verificationNotes: profile.verificationNotes,
          verifiedAt,
          verifiedBy: profile.verifiedBy,
          onboardingCompleted: profile.onboardingCompleted,
          updatedAt: now,
        },
      });
  }

  for (const product of DEMO_PRODUCTS) {
    await db
      .insert(products)
      .values({
        ...product,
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
          imageAlt: product.imageAlt,
          isHeritage: product.isHeritage,
          story: product.story,
          prepGuide: product.prepGuide,
          storageTips: product.storageTips,
          nutritionalNotes: product.nutritionalNotes,
          culinaryUses: product.culinaryUses,
          peakSeasons: product.peakSeasons,
          seasonType: product.seasonType,
          sourcingNotes: product.sourcingNotes,
          safeTempMinC: product.safeTempMinC,
          safeTempMaxC: product.safeTempMaxC,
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
          storageNeeds: batch.storageNeeds,
          actualStorage: batch.actualStorage,
          pickupWindowStart: batch.pickupWindowStart,
          pickupWindowEnd: batch.pickupWindowEnd,
          isFlagged: false,
          flagReason: null,
          updatedAt: now,
        },
      });
  }

  const seedOrders = buildSeedOrders(now);
  let orderStatusEventsCount = 0;
  for (const order of seedOrders) {
    await db
      .insert(orders)
      .values({
        id: order.id,
        orderType: order.orderType,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        status: order.status,
        paymentMethod: order.paymentMethod,
        currency: order.currency,
        totalAmountKobo: order.totalAmountKobo,
        deliveryLga: order.deliveryLga,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      })
      .onConflictDoUpdate({
        target: orders.id,
        set: {
          orderType: order.orderType,
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          status: order.status,
          paymentMethod: order.paymentMethod,
          currency: order.currency,
          totalAmountKobo: order.totalAmountKobo,
          deliveryLga: order.deliveryLga,
          updatedAt: order.updatedAt,
        },
      });

    await db
      .insert(orderItems)
      .values({
        id: order.item.id,
        orderId: order.id,
        batchId: order.item.batchId,
        quantity: order.item.quantity,
        unitPriceAtPurchaseKobo: order.item.unitPriceAtPurchaseKobo,
        discountPercentApplied: order.item.discountPercentApplied,
      })
      .onConflictDoUpdate({
        target: orderItems.id,
        set: {
          batchId: order.item.batchId,
          quantity: order.item.quantity,
          unitPriceAtPurchaseKobo: order.item.unitPriceAtPurchaseKobo,
          discountPercentApplied: order.item.discountPercentApplied,
        },
      });

    for (const event of order.events) {
      await db
        .insert(orderStatusEvents)
        .values({
          id: event.id,
          orderId: order.id,
          fromStatus: event.fromStatus,
          toStatus: event.toStatus,
          actorId: event.actorId,
          actorRole: event.actorRole,
          note: event.note,
          createdAt: event.createdAt,
        })
        .onConflictDoNothing({ target: orderStatusEvents.id });
      orderStatusEventsCount += 1;
    }
  }

  const seedQuotes = buildSeedQuotes(now);
  for (const quote of seedQuotes) {
    await db
      .insert(quotes)
      .values({
        ...quote,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: quotes.id,
        set: {
          batchId: quote.batchId,
          productId: quote.productId,
          distributorId: quote.distributorId,
          farmerId: quote.farmerId,
          quantity: quote.quantity,
          offeredUnitPriceKobo: quote.offeredUnitPriceKobo,
          counterUnitPriceKobo: quote.counterUnitPriceKobo,
          status: quote.status,
          message: quote.message,
          farmerNote: quote.farmerNote,
          expiresAt: quote.expiresAt,
          updatedAt: now,
        },
      });
  }

  const seedTempLogs = buildSeedTemperatureLogs(now);
  for (const log of seedTempLogs) {
    await db
      .insert(batchTemperatureLogs)
      .values({
        ...log,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: batchTemperatureLogs.id,
        set: {
          recordedTempC: log.recordedTempC,
          storageCondition: log.storageCondition,
          temperatureBreach: log.temperatureBreach,
          note: log.note,
          recordedAt: log.recordedAt,
        },
      });
  }

  const seedAuditLogs = buildSeedAuditLogs(now);
  for (const log of seedAuditLogs) {
    await db
      .insert(auditLogs)
      .values({
        ...log,
        ipAddress: null,
      })
      .onConflictDoNothing({ target: auditLogs.id });
  }

  return {
    users: DEMO_USERS.length,
    accountsCreated,
    farmerProfiles: DEMO_FARMER_PROFILES.length,
    distributorProfiles: DEMO_DISTRIBUTOR_PROFILES.length,
    products: DEMO_PRODUCTS.length,
    batches: seedBatches.length,
    orders: seedOrders.length,
    orderStatusEvents: orderStatusEventsCount,
    quotes: seedQuotes.length,
    temperatureLogs: seedTempLogs.length,
    auditLogs: seedAuditLogs.length,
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
  assertSeedAllowed(process.env);
  const db = getDb();
  try {
    const summary = await seedDatabase(db);
    console.log(
      `Seed complete: ${summary.users} users (${summary.accountsCreated} new login accounts), ${summary.farmerProfiles} farmer profiles, ${summary.distributorProfiles} distributor profiles, ${summary.products} products, ${summary.batches} batches, ${summary.orders} orders (${summary.orderStatusEvents} status events), ${summary.quotes} quotes, ${summary.temperatureLogs} temperature logs, ${summary.auditLogs} audit logs.`,
    );
    console.log(`Demo password for all seeded accounts: ${SEED_DEMO_PASSWORD}`);
    return summary;
  } finally {
    await closeDatabase();
  }
}

export function assertSeedAllowed(
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.NODE_ENV === 'production' && env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error(
      'Refusing to seed production without ALLOW_PRODUCTION_SEED=true',
    );
  }
}

if (import.meta.main) {
  runSeedCli().catch((error: unknown) => {
    console.error('Database seed failed:', error);
    process.exitCode = 1;
  });
}
