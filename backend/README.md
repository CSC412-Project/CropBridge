# CropBridge Backend (`backend/`)

NestJS REST API running on **Bun `1.5.0`**, backed by **PostgreSQL + Drizzle ORM**, **Better Auth**, and **Zod** validation.

## API Rules at a Glance

- **Prefix:** `/api/v1/`
- **Format:** Raw JSON (no `{ success, data, message }` wrapper)
- **Swagger Docs:** `http://localhost:3000/api/v1/docs` (OpenAPI JSON at `/api/v1/docs-json`)
- **Auth Base Path:** `/api/v1/auth/*` (Better Auth, cookie/session + CORS `credentials: true`)
- **Currency:** `NGN` (stored internally as integer kobo; exposed in JSON as NGN numbers)
- **Locations:** Strictly the 31 LGAs of Akwa Ibom State (`GET /api/v1/meta/lgas` returns `{ currency: "NGN", lgas: [...] }`)
- **Errors:** Raw JSON `{ statusCode, error, message, issues? }` via global filter; request validation uses Zod (`ZodValidationPipe`)

## Auth & User Profiles (`CB-05`)

- **Better Auth:** Mounted at `/api/v1/auth/*` (email + password enabled). Sign-up requests
  (`POST /api/v1/auth/sign-up/email`) accept `name`, `email`, `password`, required `lga`
  (one of the 31 Akwa Ibom LGAs), and optional `role` (`FARMER` | `DISTRIBUTOR` | `CUSTOMER`,
  default `CUSTOMER`).
- **Session cookies:** Send requests with `credentials: 'include'` from the React app.
  Better Auth trusted origins come from `FRONTEND_URL` (comma-separated values supported).
- **Profile endpoints:** `GET /api/v1/users/me` and `PATCH /api/v1/users/me` (updates
  `name` and/or `lga` only) require a valid session cookie.
- **Guards & decorators:** `AuthGuard`, `RolesGuard`, `@Roles(...)`, and `@CurrentUser()`
  are exported from the global `AuthModule` for protecting feature controllers.
- **Raw body handling:** `main.ts` boots Nest with `bodyParser: false`; the app parses JSON
  for all non-auth routes while forwarding `/api/v1/auth/*` raw streams to Better Auth.

## Database Seed (`CB-06`)

Run migrations first, then seed (idempotent — safe to re-run without duplicating users, accounts,
products, or batches):

```bash
bun run db:migrate
bun run db:seed
```

The seed creates 5 demo users with working Better Auth email+password credentials, 10 crops
(6 Akwa Ibom heritage foods: Afang, Atama, Editan, Cocoyam, Waterleaf, Ukwa), and 6 batches:
`FRESH` Waterleaf (Uyo, 72h), `EXPIRING_SOON` Afang (Uyo, 18h), `EXPIRED` Plantain (Ikot Ekpene),
a traced Cocoyam wholesale chain (farmer batch in Ikot Ekpene -> distributor child batch in Eket
with the exact same `harvestedAt`/`expiresAt` and `sourceBatchId`), and fresh distributor Ukwa
(Itu, 60h). Batch expiry times are computed relative to the seed run time.

### Demo Login Accounts

All demo accounts use the password **`CropBridge123!`**. Sign in via
`POST /api/v1/auth/sign-in/email` with JSON `{ "email": "...", "password": "..." }`.

| Role          | Name              | Email                                | LGA         | Password         |
| :------------ | :---------------- | :----------------------------------- | :---------- | :--------------- |
| `FARMER`      | Emem Bassey       | `farmer.uyo@cropbridge.test`         | Uyo         | `CropBridge123!` |
| `FARMER`      | Aniekan Udo       | `farmer.ikot-ekpene@cropbridge.test` | Ikot Ekpene | `CropBridge123!` |
| `DISTRIBUTOR` | Idongesit Effiong | `distributor.eket@cropbridge.test`   | Eket        | `CropBridge123!` |
| `DISTRIBUTOR` | Ekaette Akpan     | `distributor.itu@cropbridge.test`    | Itu         | `CropBridge123!` |
| `CUSTOMER`    | Blessing Okon     | `customer.abak@cropbridge.test`      | Abak        | `CropBridge123!` |

## Products & Heritage Awareness (`CB-07`)

- **`GET /api/v1/products`** — Raw JSON array of products. Optional query filters:
  `?heritage=true|false`, `?category=` (case-insensitive exact match), and `?search=`
  (case-insensitive match across name, local name, and category).
- **`GET /api/v1/products/:id`** — Returns full product awareness content (`localName`,
  `story`, `prepGuide`, `storageTips`, and `isHeritage`) plus `retailStock`: currently
  buyable, non-expired `DISTRIBUTOR` batches for that product, ordered FEFO (`expiresAt`
  ascending) with compute-on-read freshness fields and NGN prices. Optional
  `?lga=` filters stock to one of the 31 Akwa Ibom LGAs; farmer-owned, expired, and
  sold-out batches are excluded.
- Invalid UUIDs, LGA values, or filter values return raw JSON `400` validation errors;
  unknown product IDs return raw JSON `404`. Swagger metadata is available at
  `/api/v1/docs`.

## Batches & Farmer Inventory (`CB-09`)

- **`POST /api/v1/batches`** — `FARMER` only (session required). Creates a batch from
  `productId`, Akwa Ibom `lga`, `unit`, `quantityAvailable` (> 0), and `unitPrice` in NGN
  (> 0, stored as integer kobo). Optional `harvestedAt` defaults to now; optional
  `expiresAt` defaults to `harvestedAt + product.defaultShelfLifeHours`. `expiresAt` must be
  after `harvestedAt` and in the future; unknown products return `404`.
- **`GET /api/v1/batches/mine`** — Authenticated owner inventory history (raw JSON array)
  including `FRESH`, `EXPIRING_SOON`, and `EXPIRED` batches, with compute-on-read freshness
  and NGN pricing.
- **`PATCH /api/v1/batches/:id`** — Owner only; updates `unitPrice` and/or
  `quantityAvailable` only. `harvestedAt` and `expiresAt` are immutable (rejected with
  `400`), and non-owners receive `403`.
- **`GET /api/v1/batches/:id`** — Public raw JSON batch detail including computed freshness,
  NGN unit/effective prices, `sourceBatchId` (traceability), and `isBuyable`.
- Malformed UUIDs/LGAs/dates return raw JSON `400`; missing batches return raw JSON `404`.
  Swagger docs are available at `/api/v1/docs`.

## Production Run Modes

- **Single executable (verified in `CB-02`):** `bun run build` runs `bun compile` and produces
  `backend/cropbridge-api` (no `dist/` folder and no TypeScript-to-JavaScript emit step).
  Run it with `PORT=3000 ./cropbridge-api`. NestJS optional peer imports
  (`@nestjs/websockets/socket-module`, `@nestjs/microservices`, `class-validator`,
  `class-transformer`) are marked external because they are not installed/used.
  The executable was verified from outside the repo and served `GET /api/v1/health` with HTTP 200.
- **TypeScript directly with Bun:** `bun run start` (or `bun run start:dev` for watch mode).
  Bun runs `.ts` sources directly; there is no build/transpile step.

## Environment Setup

```bash
cp .env.example .env
# Update DATABASE_URL and BETTER_AUTH_SECRET
```

## Key Commands (Run Inside `backend/`)

- `bun test` — Run unit & integration tests
- `bun lint` — Lint check (configured in `CB-01`)
- `bun fmt` — Format code (configured in `CB-01`)
- `bun run start` — Start API directly from TypeScript (`src/main.ts`)
- `bun run start:dev` — Start API in watch mode
- `bun run build` — Compile the Bun standalone executable `cropbridge-api` with `bun compile`
- `bun run typecheck` — Type-check with Bun's native `bun check` (no JS output; also available from the repo root via `bun run typecheck`)
- `bun run db:generate` — Generate Drizzle migration files
- `bun run db:migrate` — Apply migrations to PostgreSQL
- `bun run db:seed` — Seed demo users, Akwa Ibom crops, and sample batches (added in `CB-06`)
