# MADAR V3 — Integrations & Environment Variables Map

*(Names and locations only — NEVER store real secret values here.)*

| Variable / Integration | Purpose | Scope | Rotation / Safety |
|---|---|---|---|
| `MADAR_V3_MODE` | Local runtime mode (`local-test`) | Local API | Rejects external modes |
| `MADAR_V3_HOST` | Loopback host (`127.0.0.1`) | Local API | Enforced by `boundaries.mjs` |
| `MADAR_V3_API_PORT` / `MADAR_V3_WEB_PORT` | Fixed local ports (`4174` / `4173`) | Local API/Web | Enforced by `boundaries.mjs` |
| `MADAR_V3_DATA_ROOT` | Local isolated data folder (`./.local-data`) | Local API | Must stay inside `system/` |
| `MADAR_V3_LOCAL_DB_NAME` | Local Postgres DB allowlist | Local DB scripts | Never point tests at persistent DBs |
| `MADAR_ORIGIN_URL` / `MADAR_SYNC_SECRET` / `BLOB_READ_WRITE_TOKEN` | Legacy root `api/v3.mjs` proxy/buffer | DISABLED in preview | Rotate if ever exposed; exclude from preview |
| Windows DPAPI / Defender AMSI | Local file encryption & scan | Local Windows | No secrets stored on disk |
