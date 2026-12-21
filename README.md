# CropBridge

**CSC 412 Class Project** — A trimmed **two-tier perishable agricultural produce marketplace and traditional ("olden days") food awareness platform** scoped to **Akwa Ibom State, Nigeria** (all 31 LGAs, currency: `NGN`).

## How CropBridge Works

1. **Farmer -> Distributor (`WHOLESALE`):** Farmers list harvested perishable crops as dated **batches** (preserving `harvested_at` and `expires_at`). Distributors browse active batches sorted **FEFO (First Expired, First Out)** and buy wholesale. When delivered, the system spawns a distributor-owned child batch linked via `source_batch_id` with **non-resetting shelf life**.
2. **Distributor -> End User (`RETAIL`):** End users browse active distributor stock filtered by Akwa Ibom LGA and heritage category, checking out via mock checkout (`PAY_ON_DELIVERY` / `MOCK_PAID`) inside atomic PostgreSQL transactions.
3. **Traditional Food Awareness:** Heritage ("olden days") Akwa Ibom crops live in `products` with `story`, `prep_guide`, and `storage_tips`, linked directly to currently buyable retail distributor stock.
4. **Compute-on-Read Freshness:** No cron jobs or Redis — `FRESH` (`> 48h`), `EXPIRING_SOON` (`<= 48h`, auto `20%` discount), and `EXPIRED` (`<= 0h`, hidden from buying) are calculated dynamically from `expires_at`.

## Repository Structure

- `Agents.md` — Rules, domain specs, Bun `1.5.0` enforcement, and 1-feature-per-session workflow for AI coding tools.
- `progress.md` — Backend feature roadmap (`CB-01`–`CB-16`) with `not started` / `working` / `blocked` / `completed` statuses.
- `changelog.md` — Append-only session change log.
- `prompt.md` — Copy-paste prompts to kick off any AI agent session.
- `backend/` — NestJS + Bun `1.5.0` + PostgreSQL + Drizzle ORM + Better Auth + Zod API (`/api/v1/`, raw JSON).
- `frontend/` — Reserved for the React teammate (not modified by backend AI sessions).

## Quick Start

1. Confirm Bun version is `1.5.0`:
   ```bash
   bun --version
   ```
   If not `1.5.0`:
   - macOS/Linux/WSL: `curl -fsSL https://bun.sh/install | bash -s "bun-v1.5.0"`
   - Windows PowerShell: `powershell -c "& {$(irm https://bun.sh/install.ps1)} -Version 1.5.0"`
2. Start your first AI session by copying prompt #1 from `prompt.md` (which executes `CB-01`).
3. See `backend/README.md` for environment setup, database commands, and demo accounts once seeded.
