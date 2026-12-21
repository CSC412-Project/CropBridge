# progress.md — CropBridge Backend Feature Tracker

**Project:** CropBridge (CSC 412 Class Project) — Backend API (`backend/`)
**Deadline:** February 2027
**Stack:** NestJS + Bun `1.5.0` + PostgreSQL + Drizzle ORM + Better Auth + Zod + `/api/v1/` (raw JSON)
**Scope:** Akwa Ibom State (31 LGAs only) | Currency: `NGN` | Frontend is out of scope for agents.
**Last Updated:** 2026-12-21

---

## Status Legend

Only use these exact four state values:

- `not started` — Ready once dependencies are `completed`.
- `working` — Currently claimed by an agent session (limit: **1** feature at a time).
- `blocked` — Cannot proceed until a dependency, environment requirement, or decision is resolved (reason required in Notes).
- `completed` — Implemented, verified (`bun test`, `bun lint`, `bun fmt` all passed), and logged in `changelog.md`.

## Progress Snapshot

| State | Count |
| :--- | :---: |
| `completed` | 8 |
| `working` | 0 |
| `blocked` | 0 |
| `not started` | 8 |
| **Total** | **16** |

*(Update the counts above whenever you change a feature status.)*

---

## Backend Feature Queue

### Phase 0: Environment & Scaffolding

| ID | Feature | Depends On | Status | Acceptance Criteria | Notes / Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CB-01` | **Project Bootstrap, Bun 1.5.0 Pin & Tooling Setup** | None | `completed` | Verify Bun `1.5.0` (upgrade if needed). Install NestJS core/common/platform-express, `reflect-metadata`, `rxjs`, `@nestjs/swagger`, `@nestjs/config`, `zod`, `drizzle-orm`, `pg`, `drizzle-kit`, `better-auth`, `@types/pg`. Configure `backend/tsconfig.json`, `GET /api/v1/health` returning raw JSON `{ status, timestamp, service }`. Check if Bun `1.5.0` has native `bun lint` / `bun fmt`; otherwise install Biome and wire `lint` & `fmt` scripts in `backend/package.json`. Confirm `bun test`, `bun lint`, `bun fmt` pass. | Keep `packageManager: "bun@1.5.0"` and `engines.bun: "1.5.0"` in both root and `backend/package.json`. Native Bun 1.5.0 `bun lint` / `bun fmt` confirmed and used (no Biome; `backend/package.json` has no lint/fmt script overrides, configured via `backend/bunfig.toml`). Root `tsconfig.json` enables legacy decorators so `bun test` also passes from repo root, and root `@types/bun` devDependency resolves `bun:test` for editors. `.env` path resolved from `import.meta.dir` (cwd-independent); `PORT` validated via `resolvePort()`. |
| `CB-02` | **Bun Single-Binary Compile Smoke Test** | `CB-01` | `completed` | Timeboxed check: run `bun build --compile` against the minimal NestJS app + Zod + `pg` import stub. Verify compiled binary boots and serves `/api/v1/health` (if it fails due to NestJS reflection/dynamic `require`/driver bundling, document exact error & lock fallback runtime command `bun run dist/main.js`). Add result to `changelog.md` & update `backend/README.md`. | Fallback is acceptable; do NOT spend days fighting bundler edge cases. Result: `bun compile` (no `bun build --compile`, no JS emit, no `dist/`) builds `backend/cropbridge-api` via `bun run build`, with 5 missing optional NestJS peers marked `--external` (`@nestjs/websockets/socket-module`, `@nestjs/microservices/microservices-module`, `@nestjs/microservices`, `class-validator`, `class-transformer`); `src/smoke-deps.ts` confirms Zod + `pg` bundle. Binary ran from `/tmp` and served `GET /api/v1/health` HTTP 200; direct TS run via `bun run start` also served HTTP 200. |
| `CB-03` | **Shared Constants, 31 Akwa Ibom LGAs, NGN Helpers & Zod/Swagger Infrastructure** | `CB-01` | `completed` | Create `src/common/`: exact 31 Akwa Ibom LGA constant array + Zod enum (`akwaIbomLgaSchema`), `CURRENCY = 'NGN'`, kobo-to-NGN helpers (`koboToNgn`, `ngnToKobo`), `EXPIRING_SOON_HOURS` & `EXPIRING_DISCOUNT_PERCENT` env config schema, global `ZodValidationPipe`, global raw-JSON HTTP exception filter, Swagger mounted at `/api/v1/docs`, CORS configured from `FRONTEND_URL` (`credentials: true`), and `GET /api/v1/meta/lgas` returning `{ currency: 'NGN', lgas: [...] }`. Unit tests pass. | Implemented under `src/common/`, `src/meta/`, and `src/app.setup.ts`; globally registered `APP_PIPE`/`APP_FILTER`; integration tests cover `/api/v1/meta/lgas`, `/api/v1/docs`, CORS, and raw JSON errors. Canonical 31 LGAs listed in `Agents.md` Section 7. |

### Phase 1: Database, Auth & Seed Data

| ID | Feature | Depends On | Status | Acceptance Criteria | Notes / Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CB-04` | **PostgreSQL Connection & Drizzle ORM Schema** | `CB-03` | `completed` | Create `src/db/index.ts` (`pg` Pool + Drizzle instance) and `src/db/schema/` tables: Better Auth tables (`user` with `role` & `lga` extra fields, `session`, `account`, `verification`) plus `products`, `batches` (with nullable self-FK `source_batch_id`), `orders` (`currency` default `'NGN'`), and `order_items`. Generate initial Drizzle migration (`bun run db:generate`) and apply migration (`bun run db:migrate`). Verify schema types & FK constraints. | Requires reachable `DATABASE_URL`. If PostgreSQL is unavailable in agent sandbox, verify `db:generate` and mark `blocked` pending live DB migration. | `src/db/schema/` defines all 8 tables with camelCase TS keys mapped to snake_case SQL columns; enums/checks/indexes/FKs verified. Generated `drizzle/0000_purple_silk_fever.sql` and applied it successfully to a temporary local PostgreSQL 18 instance (ephemeral `/tmp`, no `.env` committed); migration rerun was a no-op and FK/check constraints rejected invalid rows. `src/db/index.ts` exposes lazy `getDb()`/`getPool()`/`closeDatabase()` plus validated `resolveDatabaseUrl()`/`createDatabase()`. |
| `CB-05` | **Better Auth Integration (`/api/v1/auth/*`) & Role Guards** | `CB-04` | `completed` | Configure Better Auth with `drizzleAdapter(db, { provider: 'pg' })`, `basePath: '/api/v1/auth'`, email+password auth, extra `user` fields `role` (`FARMER`/`DISTRIBUTOR`/`CUSTOMER`) and `lga` (validated against 31 Akwa Ibom LGAs). Handle NestJS `bodyParser: false` safely so `/api/v1/auth/*` receives raw body while other routes parse JSON. Implement `AuthGuard`, `RolesGuard`, `@CurrentUser()`, `@Roles()`, `GET /api/v1/users/me`, and `PATCH /api/v1/users/me` (update `name`/`lga`). Tests cover auth guard & role enforcement. | Keep `BETTER_AUTH_SECRET` strictly in `.env`. Raw JSON responses only. Implemented `AuthModule` (global) with lazy Better Auth instance, `drizzleAdapter` scoped to schema, Zod-validated `user.role` (default `CUSTOMER`) and required `user.lga`; `trustedOrigins` from `FRONTEND_URL`. `main.ts` boots with `bodyParser: false`; conditional JSON parser skips `/api/v1/auth/*`, forwarding raw streams to `toNodeHandler(auth)`. Added guards/decorators plus session-protected `GET`/`PATCH /api/v1/users/me`. Live-verified sign-up/sign-in/sign-out/get-session/profile update against temporary PostgreSQL 18.3 with migrated schema. |
| `CB-06` | **Idempotent Database Seed Script (`src/db/seed.ts`)** | `CB-05` | `completed` | Create idempotent `src/db/seed.ts` runnable via `bun run db:seed`. Seed 5 demo users (2 Farmers, 2 Distributors, 1 Customer across Akwa Ibom LGAs e.g. Uyo, Ikot Ekpene, Eket, Abak, Itu) with working Better Auth login credentials. Seed 10 perishable crops (at least 6 Akwa Ibom/traditional heritage foods: e.g., Afang, Atama, Editan, Cocoyam, Waterleaf, Ukwa, plus Ugu, Uziza, Native Pepper, Plantain) with `localName`, `story`, `prepGuide`, `storageTips`, `defaultShelfLifeHours`. Seed `FRESH`, `EXPIRING_SOON`, and `EXPIRED` batches plus 1 traced wholesale->distributor batch chain. Document demo credentials in `backend/README.md`. | Implemented deterministic-ID upserts in `src/db/seed.ts` (fixed user/product/batch IDs, Better Auth credential accounts hashed via `better-auth/crypto`, relative batch timestamps, token `CropBridge123!`). Seeds 5 users (2 FARMER, 2 DISTRIBUTOR, 1 CUSTOMER), 10 products (6 heritage), and 6 batches including FRESH/EXPIRING_SOON/EXPIRED plus traced farmer->distributor Cocoyam chain with identical `harvestedAt`/`expiresAt`. Live-verified twice against temporary PostgreSQL 18.3: stable counts (5 users, 5 accounts, 10 products, 6 batches) and all 5 demo logins succeed via Better Auth `signInEmail`. Demo credentials documented in `backend/README.md`. `bun test` 76 pass / 0 fail, `bun lint` and `bun fmt` clean. |

### Phase 2: Product Catalog & Traditional Food Awareness

| ID | Feature | Depends On | Status | Acceptance Criteria | Notes / Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CB-07` | **Products & Heritage Awareness Module (`/api/v1/products`)** | `CB-05`, `CB-08` | `completed` | Implement `ProductsModule`: `GET /api/v1/products` (filters: `?heritage=true`, `?category=`, `?search=`) and `GET /api/v1/products/:id` (returns full heritage `story`, `prepGuide`, `storageTips`, `localName`, AND currently buyable non-expired `DISTRIBUTOR` retail stock matching optional `?lga=` so awareness pages link directly to buyable items). Raw JSON responses + Swagger docs + tests. | Implemented `src/products/` (`ProductsModule`, controller, service, Zod schemas, mapping utilities). List filters validate heritage boolean, trimmed category, and case-insensitive literal search across name/localName/category. Detail returns full heritage content plus `retailStock` (FEFO `expiresAt ASC`) joined to `DISTRIBUTOR` users, excluding farmer-owned, expired, and zero-stock batches, with optional validated 31-LGA filter, compute-on-read freshness/NGN prices from `CB-08`, raw JSON 400/404 errors, and full Swagger metadata. Live-verified against temporary PostgreSQL 18 after migrate/seed plus extra expired/sold-out/farmer/other-LGA batches; `bun test` 109 pass / 0 fail, `bun lint` and `bun fmt` clean. |

### Phase 3: Perishable Inventory & Freshness Engine

| ID | Feature | Depends On | Status | Acceptance Criteria | Notes / Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CB-08` | **Freshness & Auto-Markdown Utility (`batches/freshness.util.ts`)** | `CB-03` | `completed` | Pure, zero-IO domain utility computing on read (no cron/Redis): `hoursLeft`, `freshnessStatus` (`FRESH` >48h, `EXPIRING_SOON` 0<h<=48h, `EXPIRED` <=0h), `discountPercent` (20% when `EXPIRING_SOON`, 0% otherwise), `effectiveUnitPriceKobo`, `effectiveUnitPrice` (NGN), `unitPrice` (NGN), `currency: 'NGN'`, `isBuyable`. Thresholds injectable/configurable via env. Comprehensive `bun test` boundary tests (`48.1h`, `48.0h`, `12h`, `0h`, `-5h`, `qty=0`). | Implemented pure utilities in `src/batches/freshness.util.ts` (`computeHoursLeft`, `getFreshnessStatus`, `computeDiscountPercent`, `computeEffectiveUnitPriceKobo`, `computeBatchFreshness`, `resolveFreshnessThresholds`) using env thresholds via `parseDomainConfig()` with injectable overrides. `hoursLeft` rounded to 1 decimal; `effectiveUnitPriceKobo` rounded integer kobo; `isBuyable = quantityAvailable > 0 && hoursLeft > 0`. Boundary tests in `test/freshness.test.ts`. |
| `CB-09` | **Batches CRUD & Farmer/Owner Management (`/api/v1/batches`)** | `CB-04`, `CB-05`, `CB-08` | `completed` | Implement `POST /api/v1/batches` (`FARMER` only; Zod validates Akwa Ibom `lga`, `unitPrice` NGN > 0 converted to kobo, `quantityAvailable` > 0, `expiresAt` > `harvestedAt` & not in past; optional `expiresAt` defaults from `product.defaultShelfLifeHours`), `GET /api/v1/batches/mine` (owner sees `FRESH`, `EXPIRING_SOON`, AND `EXPIRED` history), `PATCH /api/v1/batches/:id` (owner only; update price/qty only — **never mutate `harvestedAt` or `expiresAt`**), and `GET /api/v1/batches/:id` (includes computed freshness + `sourceBatchId`). Tests pass. | Implemented `src/batches/` (`BatchesModule`, controller, service, Zod schemas, mapping/timeline utilities); registered in `AppModule`. `POST /batches` is `FARMER` only (AuthGuard + RolesGuard), validates 31-LGA/NGN/numeric/timing rules, defaults `harvestedAt` to now and optional `expiresAt` from product `defaultShelfLifeHours`, rejects unknown products `404` and past/<=harvest expiry `400`. `GET /mine` returns owner history including expired (FEFO order); `PATCH /:id` allows owner price/qty updates only (timestamps rejected `400`, non-owner `403`); `GET /:id` is public with computed freshness + `sourceBatchId`; `/mine` registered before `/:id`. Live-verified against temporary PostgreSQL 18.3 after migrate/seed (create default/explicit expiry, 20% markdown, history, immutable PATCH, role/ownership/validation errors). `bun test` 131 pass / 0 fail, `bun lint` and `bun fmt` clean. |
| `CB-10` | **Marketplace Discovery & FEFO Sorting** | `CB-09` | `not started` | Implement `GET /api/v1/batches/wholesale` (`DISTRIBUTOR` only — active, non-expired, `qty > 0` batches owned by `FARMER`s) and `GET /api/v1/batches/retail` (public / `CUSTOMER` — active, non-expired, `qty > 0` batches owned by `DISTRIBUTOR`s). Both support `?productId=`, `?lga=` (validated Akwa Ibom LGA), `?expiringSoon=true`, `?heritage=true` and sort strictly **FEFO (`expires_at ASC`)**. Zero expired/sold-out leakage verified by tests. | Check route ordering in NestJS so `/wholesale`, `/retail`, `/mine` register before `/:id`. |

### Phase 4: Two-Tier Orders, Custody Transfer & Traceability

| ID | Feature | Depends On | Status | Acceptance Criteria | Notes / Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CB-11` | **Wholesale Order Creation (Farmer -> Distributor)** | `CB-05`, `CB-10` | `not started` | Implement `POST /api/v1/orders/wholesale` (`DISTRIBUTOR` only). Single `FARMER` seller per order. Runs inside **one PostgreSQL transaction with `SELECT ... FOR UPDATE`** row locks: verifies seller role, batch ownership, `isBuyable` (not expired, sufficient stock); applies `effectiveUnitPriceKobo` (including 20% near-expiry discount); decrements farmer batch stock atomically; inserts `orders` (`order_type: 'WHOLESALE'`, `status: 'PENDING'`, `currency: 'NGN'`) and `order_items`. Rejects expired/insufficient/mixed-seller requests with clear `400`/`409` raw JSON. Tests pass. | Prevents overselling under concurrent requests. |
| `CB-12` | **Wholesale Order Lifecycle & Non-Resetting Child Batch Transfer** | `CB-11` | `not started` | Implement `PATCH /api/v1/orders/:id/status` for `WHOLESALE`: `FARMER` seller (`PENDING->CONFIRMED`, `CONFIRMED->DELIVERED`, `PENDING->CANCELLED`, `CONFIRMED->CANCELLED`); `DISTRIBUTOR` buyer (`PENDING->CANCELLED`, `CONFIRMED->DELIVERED`). On **`CONFIRMED->DELIVERED`**, atomically spawn distributor-owned child `batches` with `source_batch_id` = farmer batch ID and **EXACT copied `harvested_at` & `expires_at`** (no shelf-life reset!), `lga` = distributor's LGA. On **`->CANCELLED`**, atomically restore quantities exactly once (guarded transition). Tests prove exact timestamp inheritance & idempotent cancel. | Headline defense feature. |
| `CB-13` | **Retail Order Creation & Lifecycle (Distributor -> End User)** | `CB-05`, `CB-10`, `CB-12` | `not started` | Implement `POST /api/v1/orders/retail` (`CUSTOMER` only; mock checkout `paymentMethod`: `'PAY_ON_DELIVERY' | 'MOCK_PAID'`, single `DISTRIBUTOR` seller per order). Uses identical transactional `SELECT ... FOR UPDATE` stock locking, rejects expired/sold-out/farmer-direct batches, applies `effectiveUnitPriceKobo`, inserts `orders` (`order_type: 'RETAIL'`, `currency: 'NGN'`) + `order_items`. Extend `PATCH /api/v1/orders/:id/status` for retail seller/buyer transitions and single-restore cancellation. Tests pass. | End users ONLY buy from distributors — never straight from farmers. |
| `CB-14` | **Order Queries, In-App Expiry Alerts & Traceability Endpoint** | `CB-12`, `CB-13` | `not started` | Implement: `GET /api/v1/orders` (role-scoped buyer/seller list; filters `?orderType=`, `?status=`), `GET /api/v1/orders/:id` (buyer or seller only; returns items + NGN totals), `GET /api/v1/alerts/expiring` (`FARMER`/`DISTRIBUTOR`: returns `{ expiringSoonCount, expiredCount, expiringSoon: [...], expired: [...] }` for in-app badge), and `GET /api/v1/batches/:id/traceability` (follows `source_batch_id` back to originating farmer, LGA, `harvestedAt`, `expiresAt`). Tests pass. | Replaces email/SMS/cron alerts cleanly. |

### Phase 5: Integration Polish & Defense Handoff

| ID | Feature | Depends On | Status | Acceptance Criteria | Notes / Blockers |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CB-15` | **OpenAPI Contract Export & Full E2E Lifecycle Test** | `CB-14` | `not started` | Confirm every `/api/v1/*` route has accurate Swagger metadata (raw JSON schemas, Akwa Ibom LGA enum, NGN amounts). Add E2E test `backend/test/e2e/cropbridge-flow.test.ts` testing full chain: Farmer lists batch -> Distributor orders wholesale -> Deliver spawns child batch with **unchanged `harvestedAt` & `expiresAt`** -> Customer orders retail -> Concurrent last-unit checkout yields `409`/`400` without overselling -> Expired batch blocked -> Cancel restores stock once -> Heritage product shows linked retail stock. Export `backend/openapi.json` for the React teammate. | Hands final contract to `frontend/` teammate. |
| `CB-16` | **DB Reset Script, Final Build Check & Defense Runbook** | `CB-15` | `not started` | Implement `db:reset` script (drop/reset -> migrate -> seed) and verify clean startup from scratch. Verify chosen production run mode (compiled binary from `CB-02` if passed, else `bun run build && bun run start`). Run full `bun test`, `bun lint`, `bun fmt` cleanly. Update `README.md` and `backend/README.md` with exact setup, env vars, demo logins, and defense walkthrough steps. | Final pre-February freeze check. |

---

## React Teammate API Handoff Checklist (Non-Agent Reference)

Once `CB-15` is `completed`, share these with your frontend teammate:
- [ ] `backend/openapi.json` and live Swagger URL (`http://localhost:3000/api/v1/docs`)
- [ ] Base URL (`http://localhost:3000/api/v1`) and reminder: **raw JSON** (no `.data` wrapper)
- [ ] Better Auth base path (`/api/v1/auth/*`) + CORS `credentials: 'include'`
- [ ] Exact 31 Akwa Ibom LGAs list via `GET /api/v1/meta/lgas`
- [ ] Demo credentials for Farmer, Distributor, and Customer from `backend/README.md`
