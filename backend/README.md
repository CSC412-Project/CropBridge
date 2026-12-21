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
- `bun run typecheck` — Type-check with `tsc --noEmit` (no JS output)
- `bun run db:generate` — Generate Drizzle migration files
- `bun run db:migrate` — Apply migrations to PostgreSQL
- `bun run db:seed` — Seed demo users, Akwa Ibom crops, and sample batches (added in `CB-06`)

## Demo Login Accounts

_(Populated automatically during `CB-06` — add the seeded Farmer, Distributor, and Customer test emails/passwords here.)_
