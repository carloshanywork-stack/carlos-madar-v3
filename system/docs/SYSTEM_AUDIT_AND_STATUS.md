# MADAR V3 — System Audit & Status

**Scope:** MADAR V3 only. The archived repository-level `SYSTEM_AUDIT_AND_STATUS.md` under `_archive/` describes the legacy V1/V2 system and is not evidence for this implementation.

**Evidence boundary:** local development and synthetic fixtures only. This document records verified implementation slices, not production readiness, accounting approval, a penetration test, or certification.

## Current architecture and safety boundaries

- The application API and Windows client use local PostgreSQL `madar_v3_app` on `127.0.0.1:55432`; the database has additive V3 schema bootstrap. Do not access `madar_v3_local` or user `%APPDATA%` data as part of this work.
- V3 customer/file processing stays local. Encrypted file blobs and transfer staging are confined under `.local-data/`; original content is encrypted at rest with AES-256-GCM and the Windows content key is DPAPI-protected. File reads validate the SHA-256 digest and size.
- Authentication is server-authoritative. Password/session checks, app/device approval, and permission checks remain in the API/services. A source-peer login limit is process-local (20 failures/15 minutes); it is not a distributed limiter.
- Database business updates use PostgreSQL transactions. Filesystem moves cannot participate in a database transaction; the orphan quarantine path rechecks references within the transaction, records audit, and attempts filesystem rollback on transaction failure. Quarantine remains recoverable and is not a deletion mechanism.
- `madar_v3_app` was initially verified empty of users and business rows. A small idempotent synthetic directory/maintenance fixture is now present, identified by `DEMO-*`; no login account or credential was created. Evidence: `../.madar-development/evidence/madar-v3-app-synthetic-seed-2026-12-16.json`.

## Verified recent changes

- Windows local and packaged Electron startup connected to the fresh V3 target in isolated rehearsals; initial admin setup remains required. The owner has not supplied credentials, so no account was provisioned in `madar_v3_app`.
- Card07 file-content review uses local Windows Defender AMSI and fails closed when unavailable. Admin orphan-blob inventory, quarantine, and restore now have API/UI coverage, reference rechecks, no-overwrite restore behavior, and audit history. Focused file/API tests: 12/12; the full web rehearsal has 31 screenshots, no browser errors or horizontal overflow.
- Cards09–12 have incremental UI/service evidence. Card11 cycle list/reference/create/area-publication endpoints and UI were exercised with a temporary CIB synthetic tenant. Card12's authenticated UI rehearsal selected and previewed an encrypted synthetic JPEG, saved a report snapshot, and exported both PDF and PPTX; it checked MIME/signatures and internal-note privacy. Report API/service/document tests: 7/7.
- Card24 added API/integration coverage for emergency status, heartbeat, and reconciliation. Testing caught that heartbeat integration preferred a client-supplied device ID over the authenticated session; it now binds only `principal.deviceId`. Focused emergency/API tests: 10/10.
- Card22/23 Android builds now pass with 31/31 unit tests per flavor and AndroidTest compilation, debug, and unsigned release variants. No physical device/AVD was attached; build success is not runtime validation.
- Cards13–20, 05, 08, 25–27, and 04 have additional focused evidence in `.madar-development/TEST-RESULTS.md`; gaps remain as detailed in `.madar-development/ALL-ERRORS-AND-GAPS.md`.
- A read-only maintenance-directory service query on the actual `madar_v3_app` verified the synthetic client → area → site → machine links. This injected a test principal at service level only; it did not create a user or bypass a live API session.

## Open risks and completion gates

- Card07/22 Android runtime is unverified: Room migration, Keystore, camera pipeline, process-death recovery, and real-device upload still require an Android handset or AVD.
- Card07 file-store power-loss recovery and complete DPAPI + database + blob backup/restore have not been drilled. Quarantine does not substitute for a tested recovery kit.
- Cards09–20 remain incremental, not complete. In particular PPTX UI export, GPS runtime, payroll/finance review, stock/custody policies, quotation-to-production, sales settlement, and workshop closeout require their own end-to-end evidence.
- LAN operation, NSIS install/upgrade, source-data reconciliation, and final acceptance remain open. Never infer production readiness from a synthetic rehearsal.
- The full serial suite after the Card24 heartbeat-identity fix passed 228/228. Final checks passed: syntax 195 modules, schema draft 1/1, and runtime boundaries.

## Required continuation order

1. Finish Card07 as far as local evidence allows; record Android-only blockers without claiming handset validation.
2. Continue Phase 2 Cards09–20 in order.
3. Continue Phases 3, 4, and 5 in the project plan’s order, updating evidence and this status report after verified slices.
