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

## Architecture & Separation of Concerns

The backend is organized into explicit layers so HTTP, business logic, validation, and persistence stay independent:

| Layer                             | Location                                                                                        | Responsibility                                                                                                                |
| :-------------------------------- | :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **Controllers**                   | `src/<domain>/*.controller.ts`                                                                  | Route definitions, auth/role guards, request pipes, and delegation to services. Controllers contain no SQL or business rules. |
| **API contracts / docs**          | `src/<domain>/*.docs.ts`                                                                        | Swagger/OpenAPI request and response schema definitions, kept out of controllers.                                             |
| **Validation schemas**            | `src/<domain>/*.schemas.ts`                                                                     | Zod input validation and type inference only.                                                                                 |
| **Services**                      | `src/<domain>/*.service.ts`                                                                     | Business rules, access checks, transaction orchestration, and HTTP error mapping. Services never build SQL queries.           |
| **Repositories**                  | `src/<domain>/*.repository.ts`                                                                  | All Drizzle/PostgreSQL reads, writes, joins, locks, and transaction scoping.                                                  |
| **Pure domain utilities**         | `src/<domain>/*.util.ts`, `freshness.util.ts`                                                   | Zero-IO pricing/freshness/FEFO/traceability rules and row-to-JSON mappers.                                                    |
| **Data access infrastructure**    | `src/db/database.service.ts`, `database.module.ts`                                              | Global lazy `DatabaseService` injected into repositories; connection lifecycle remains in `src/db/index.ts`.                  |
| **Cross-cutting HTTP/auth setup** | `src/common/http/`, `src/common/docs/`, `src/auth/auth.middleware.ts`, `src/auth/auth.paths.ts` | CORS config, raw JSON body parsing, Swagger setup, and Better Auth mount are composed in `src/app.setup.ts`.                  |

Feature modules (`ProductsModule`, `BatchesModule`, `OrdersModule`, `AlertsModule`, `UsersModule`, `AuthModule`) register only their own controllers, services, and repositories. `AuthModule` exports guards/auth service globally without owning user-profile endpoints.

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

The seed command refuses to run when `NODE_ENV=production` unless the operator explicitly sets
`ALLOW_PRODUCTION_SEED=true`. Avoid this override in production because demo accounts use a shared
known password.

For a completely clean local database, run `bun run db:reset`. This **destructively drops the
`public` schema** in the database named by `DATABASE_URL`, recreates it, applies all migrations,
and seeds demo data. Check `DATABASE_URL` before running it; never point this command at a shared
or production database.

The seed creates 8 demo users with working Better Auth email+password credentials (`1 ADMIN`,
`2 VERIFIED` + `1 PENDING` `FARMER`, `2 VERIFIED` + `1 PENDING` `DISTRIBUTOR`, `1 CUSTOMER`),
matching `farmer_profiles` and `distributor_profiles` (with `coverage_lgas`), 10 enriched crops
(6 Akwa Ibom heritage foods: Afang, Atama, Editan, Cocoyam, Waterleaf, Ukwa) with nutritional notes,
culinary uses, peak seasons, sourcing notes, `imageAlt`, and safe temperature ranges, 6 batches
with `storageNeeds`/`actualStorage` and pickup windows (`FRESH` Waterleaf in Uyo, `EXPIRING_SOON`
Afang in Uyo, `EXPIRED` Plantain in Ikot Ekpene, a traced Cocoyam wholesale chain from Ikot Ekpene
to Eket preserving `harvestedAt`/`expiresAt`/`storageNeeds`, and fresh distributor Ukwa in Itu),
2 seeded orders with `order_status_events` timelines (1 delivered wholesale, 1 confirmed retail),
2 wholesale quotes (`OPEN` and `ACCEPTED`), 2 `batch_temperature_logs` (1 safe, 1 recent breach
triggering the alert badge), and 4 starter `audit_logs`. Batch expiry times are computed relative
to the seed run time.

### Demo Login Accounts

All demo accounts use the password **`CropBridge123!`**. Sign in via
`POST /api/v1/auth/sign-in/email` with JSON `{ "email": "...", "password": "..." }`.

| Role          | Status     | Name              | Email                                | LGA         | Password         |
| :------------ | :--------- | :---------------- | :----------------------------------- | :---------- | :--------------- |
| `ADMIN`       | Active     | Nsikan Etuk       | `admin.uyo@cropbridge.test`          | Uyo         | `CropBridge123!` |
| `FARMER`      | `VERIFIED` | Emem Bassey       | `farmer.uyo@cropbridge.test`         | Uyo         | `CropBridge123!` |
| `FARMER`      | `VERIFIED` | Aniekan Udo       | `farmer.ikot-ekpene@cropbridge.test` | Ikot Ekpene | `CropBridge123!` |
| `FARMER`      | `PENDING`  | Unyime Akpabio    | `farmer.etinan@cropbridge.test`      | Etinan      | `CropBridge123!` |
| `DISTRIBUTOR` | `VERIFIED` | Idongesit Effiong | `distributor.eket@cropbridge.test`   | Eket        | `CropBridge123!` |
| `DISTRIBUTOR` | `VERIFIED` | Ekaette Akpan     | `distributor.itu@cropbridge.test`    | Itu         | `CropBridge123!` |
| `DISTRIBUTOR` | `PENDING`  | Eno Umoh          | `distributor.oron@cropbridge.test`   | Oron        | `CropBridge123!` |
| `CUSTOMER`    | Active     | Blessing Okon     | `customer.abak@cropbridge.test`      | Abak        | `CropBridge123!` |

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
cp backend/.env.example backend/.env
# Set DATABASE_URL to a local PostgreSQL database and BETTER_AUTH_SECRET to a random value of at
# least 32 characters. Keep backend/.env out of version control.
```

Required settings are `DATABASE_URL` (PostgreSQL URL), `BETTER_AUTH_SECRET` (32+ characters),
and `BETTER_AUTH_URL` (API origin). Optional settings include `PORT` (default `3000`),
`FRONTEND_URL` (default `http://localhost:5173`), `DEFAULT_CURRENCY` (`NGN`),
`EXPIRING_SOON_HOURS` (default `48`), `EXPIRING_DISCOUNT_PERCENT` (default `20`),
`REQUIRE_FARMER_VERIFICATION` (default `true`), `REQUIRE_DISTRIBUTOR_VERIFICATION` (default `true`),
`UPLOAD_DIR` (default `./uploads`), and `MAX_UPLOAD_BYTES` (default `2097152`, 2 MB).

Cloud object storage (e.g., S3/Cloudinary) is out of scope; authenticated local uploads are saved
under `/api/v1/media/:filename` after MIME/magic-byte validation with UUID filenames.

At startup, the API validates `DATABASE_URL` and runs a `SELECT 1` connection check before it starts
listening. A successful connection is logged by NestJS; if the URL is missing or PostgreSQL cannot
be reached, startup logs the failure and exits without serving requests.

## Local Setup & Defense Walkthrough

From the repository root:

```bash
bun --version                         # must print 1.5.0
cp backend/.env.example backend/.env  # then edit the local values above
cd backend
bun run db:reset                     # clean schema, migration, demo seed
bun run start                        # API on http://localhost:3000
```

Use the demo logins in **Demo Login Accounts** above. For a full defense walkthrough covering
Phases 0–10:

1. **Contract & Metadata:** Open `http://localhost:3000/api/v1/docs`, call `GET /api/v1/meta/lgas`
   (canonical 31 Akwa Ibom LGAs), and `GET /api/v1/meta/media-standards`.
2. **Onboarding & Admin Verification:** Sign in as `admin.uyo@cropbridge.test`, inspect pending
   accounts with `GET /api/v1/admin/verifications?status=PENDING`, verify the pending farmer/distributor
   via `PATCH /api/v1/admin/farmers/:userId/verify` and `PATCH /api/v1/admin/distributors/:userId/verify`,
   and confirm the entries in `GET /api/v1/admin/audit-logs` (non-admins receive `403`).
3. **Perishable Inventory & Cold-Chain Breach Alerts:** Sign in as `farmer.uyo@cropbridge.test`,
   inspect `GET /api/v1/batches/mine` and `GET /api/v1/batches/dispatch-queue`, log a manual breach
   via `POST /api/v1/batches/:id/temperature-logs`, and check `GET /api/v1/alerts/expiring` for the
   live `temperatureBreachCount` and `EXPIRING_SOON` Afang markdown.
4. **Wholesale Procurement & Non-Resetting Shelf Life:** Sign in as `distributor.eket@cropbridge.test`,
   run the read-only FEFO matcher `POST /api/v1/procurement/match`, create a wholesale order
   (`POST /api/v1/orders/wholesale`), confirm as farmer and deliver as distributor. Verify the child
   batch keeps the exact `sourceBatchId`, `harvestedAt`, `expiresAt`, and `storageNeeds` via
   `GET /api/v1/batches/:id/traceability` and inspect `GET /api/v1/orders/:id/tracking`.
5. **Verified Retail Routing, Persistent Cart & Unified Search:** Check the public verified directory
   `GET /api/v1/distributors/verified?lga=Abak`. Sign in as `customer.abak@cropbridge.test`, preview
   routing with `POST /api/v1/orders/retail/route`, add stock with `POST /api/v1/cart/items`, inspect
   `GET /api/v1/cart`, and check out with `POST /api/v1/cart/checkout`. Demo heritage discovery and
   PostgreSQL full-text search via `GET /api/v1/products/:id` and
   `GET /api/v1/search?q=afang&heritage=true`, then finish with `GET /api/v1/health`.

For the release run mode, `bun run build` creates the verified standalone `cropbridge-api` binary;
start it from `backend/` with `./cropbridge-api` after setting the same environment variables.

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
- `bun run db:reset` — Destructively recreate the configured database's `public` schema, migrate,
  and seed demo data (check `DATABASE_URL` first)
