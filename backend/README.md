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
