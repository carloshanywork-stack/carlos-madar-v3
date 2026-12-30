# MADAR V3 — Risk Register

| Risk | Severity | Mitigation |
|---|---|---|
| Shared persistent DB mutation by tests | HIGH | Phase 01 converts both tests to disposable in-memory PGlite |
| Root `api/v3.mjs` accidentally wired in Vercel preview | HIGH | `vercel.json` has no `/api/v3` rewrite; verify before any future publish |
| Binary float rounding drift in quotes/invoices | HIGH | Phase 06 uses pure `BigInt`/integer-piaster arithmetic |
| Statutory tax rules (shipping taxability, post-tax returns) | MEDIUM | Keep `shippingTaxable` explicitly configurable; require CPA review before live use |
| Native `.cdr` binary fidelity | MEDIUM | Preserve original CDR file, offer manual dimensions, mark partial (`FIX-034`) |
| Android physical device validation | MEDIUM | Keep `REQUIRES PHYSICAL DEVICE` separate from local tests |
| Historical V2 migration & mapping | MEDIUM | Deferred independent workstream; never touch V2 |
| Legal payroll compliance | MEDIUM | Owner-defined operational policy; verify labor law before live adoption |
