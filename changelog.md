# changelog.md — CropBridge Backend Change Log

Append-only log maintained by AI coding agents after EVERY feature attempt (whether `completed` or `blocked`).
**Do NOT rewrite or delete past entries.** Append new entries at the **top** of the Entries section (newest first) or bottom consistently — use **newest first** below the header.

---

## Entry Template

```markdown
## [YYYY-MM-DD] CB-XX — <Feature Title> (`completed` | `blocked`)

- **Agent / Tool:** <tool name, e.g., Cursor / Claude Code / Codex>
- **Bun Version:** `1.5.0` (note if upgraded during session)
- **Summary:** <1–3 concise sentences of what changed>
- **Files Created / Modified:**
  - `backend/...`
  - `progress.md`
  - `changelog.md`
- **Verification:**
  - `bun test`: PASS / FAIL / BLOCKED (<brief summary, e.g., 14 pass, 0 fail>)
  - `bun lint`: PASS / FAIL / BLOCKED
  - `bun fmt`: PASS / FAIL / BLOCKED
- **Notes / Gotchas / Blockers for Next Session:**
  - <anything the next agent or frontend teammate needs to know>
```

---

## Entries

## [2026-12-20] INIT — Project Start-Up Folder Created (`completed`)

- **Agent / Tool:** Project setup bootstrap
- **Bun Version:** Target pinned to `1.5.0` in `package.json` and `backend/package.json` (not yet verified in local repo)
- **Summary:** Initialized CropBridge trimmed backend project startup folder with `Agents.md`, `progress.md` (16 features: `CB-01`–`CB-16`), `changelog.md`, `prompt.md`, root & `backend/` starter configs, and `frontend/README.md` placeholder. Locked stack: NestJS + Bun `1.5.0` + PostgreSQL + Drizzle ORM + Better Auth + Zod + `/api/v1/` raw JSON + `NGN` + 31 Akwa Ibom LGAs.
- **Files Created / Modified:**
  - `Agents.md`, `progress.md`, `changelog.md`, `prompt.md`, `README.md`, `.gitignore`, `package.json`
  - `backend/package.json`, `backend/.env.example`, `backend/tsconfig.json`, `backend/drizzle.config.ts`, `backend/README.md`
  - `frontend/README.md`
- **Verification:**
  - `bun test`: Not applicable yet (runs starting `CB-01`)
  - `bun lint`: Not applicable yet (configured in `CB-01`)
  - `bun fmt`: Not applicable yet (configured in `CB-01`)
- **Notes / Gotchas / Blockers for Next Session:**
  - Next eligible feature is **`CB-01` (Project Bootstrap, Bun 1.5.0 Pin & Tooling Setup)**.
  - Do NOT touch `frontend/`.
  - Never run `git commit` or `git push`.
