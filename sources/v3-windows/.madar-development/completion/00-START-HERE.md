# MADAR V3 — Start Here (Permanent Completion Memory)

## Current local handoff

Work on `main` in the V3 workspace. Read [15-HANDOFF.md](15-HANDOFF.md),
[44-R22-LOCAL-ACCEPTANCE.md](44-R22-LOCAL-ACCEPTANCE.md),
[02-OWNER-DECISIONS.md](02-OWNER-DECISIONS.md) and
[03-REQUIREMENTS-MATRIX.md](03-REQUIREMENTS-MATRIX.md). Use the tracked
architecture, API and database maps below. The standalone prompts listed in old
records are optional historical handoffs and may be untracked. This directory
contains the working requirements and evidence. Preserve all existing files.

For verification use the R19 guard and the in-process R22 runner described in
the latest report. No server, network, sockets, persistent database, V2 access,
push or deployment is authorized. Older branch and readiness statements below
describe historical checkpoints.

- **Workspace:** `C:\Users\Carlos.wok\Desktop\carlos-madar-v3`
- **Branch:** `preview/madar-v3-integrated-ui` (base commit `463b11f` preserved)
- **Active Authorization:** `APPROVE IMPLEMENTATION — MADAR V3` (local workspace only; NO external push/deploy without `APPROVE GITHUB AND VERCEL PREVIEW`).
- **Master Specification:** `.madar-development/MADAR-V3-STANDALONE-PROMPT-V5.md` (128 decisions `D001–D128`, 16 phases `00–15` incl. `12A`/`12B`, 36 known defects `FIX-001–036`, 8 acceptance scenarios `A–H`).
- **Strict Isolation Rules:**
  - Never access Ubuntu, SSH/SCP, PM2, production APIs, MADAR V2, `madar_v3_demo`, `madar_v3_local`, or `madar_v3_app`.
  - Use in-memory PGlite and synthetic fixtures for all automated verification.
  - Never merge into `main`, force-push, or run external deployments.

## Document Map
- [01-MASTER-EXECUTION-PLAN.md](01-MASTER-EXECUTION-PLAN.md) — 16 phases mapped to P0–P4 and dependencies
- [02-OWNER-DECISIONS.md](02-OWNER-DECISIONS.md) — Approved decisions `D001–D128`
- [03-REQUIREMENTS-MATRIX.md](03-REQUIREMENTS-MATRIX.md) — Traceability matrix (`D001–D128`, `FIX-001–036`, `SCENARIO A–H`)
- [04-SYSTEM-ARCHITECTURE.md](04-SYSTEM-ARCHITECTURE.md) — Web, API, domain services, preview build, isolation boundaries
- [05-DATABASE-MAP.md](05-DATABASE-MAP.md) — Schema sources, table counts, migrations
- [06-API-CONTRACTS.md](06-API-CONTRACTS.md) — Core API routes and operation dispatcher contracts
- [07-BUSINESS-RULES.md](07-BUSINESS-RULES.md) — Pricing, cutting, inventory, finance, workshop, payroll rules
- [08-ROLE-PERMISSIONS.md](08-ROLE-PERMISSIONS.md) — 3 login roles and RBAC invariants
- [09-SCREEN-AND-BUTTON-INVENTORY.md](09-SCREEN-AND-BUTTON-INVENTORY.md) — Navigation groups and control verification tracking
- [10-TEST-RESULTS.md](10-TEST-RESULTS.md) — Executed isolated test evidence
- [11-KNOWN-ISSUES.md](11-KNOWN-ISSUES.md) — `FIX-001–036` tracker
- [12-CURRENT-STATE.md](12-CURRENT-STATE.md) — Live session checkpoint
- [13-PHASE-PROGRESS.md](13-PHASE-PROGRESS.md) — Readiness states per phase (separated levels)
- [14-CHANGELOG.md](14-CHANGELOG.md) — Verified changes by phase
- [15-HANDOFF.md](15-HANDOFF.md) — Exact next step for any incoming agent
- [16-DEPLOYMENT-STATUS.md](16-DEPLOYMENT-STATUS.md) — Preview/GitHub/Vercel status (external publishing gated)
- [17-FINAL-ACCEPTANCE.md](17-FINAL-ACCEPTANCE.md) — Scenarios `A–H` and owner checklist
- [18-INTEGRATIONS-AND-SECRETS-MAP.md](18-INTEGRATIONS-AND-SECRETS-MAP.md) — Env var names and rotation guidance (NO secret values)
- [19-RISK-REGISTER.md](19-RISK-REGISTER.md) — Technical, security, legal, and isolation risks
