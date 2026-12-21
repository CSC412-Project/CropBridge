# CropBridge Frontend (`frontend/`)

**Reserved for the React teammate.**

> **Notice for AI coding agents:** Do **NOT** create, edit, or delete files in this directory. Backend sessions are strictly scoped to `backend/`.

## Backend Integration Notes (For the React Teammate)

- **API Base URL:** `http://localhost:3000/api/v1`
- **Swagger / Contract:** `http://localhost:3000/api/v1/docs` (and `backend/openapi.json` once `CB-15` completes)
- **Responses:** Raw JSON directly (no `{ success, data, message }` envelope)
- **Auth:** Better Auth client pointed at `/api/v1/auth` with `credentials: 'include'`
- **Locations:** Populate LGA dropdowns from `GET /api/v1/meta/lgas` (31 Akwa Ibom LGAs only)
- **Currency:** Display prices in `NGN` (`₦`)
- **Suggested Routes:** `/login`, `/farmer`, `/distributor`, `/shop`, `/heritage`
