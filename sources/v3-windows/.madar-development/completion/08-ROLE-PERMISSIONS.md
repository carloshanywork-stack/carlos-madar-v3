# MADAR V3 — Role & Permission Matrix

Exactly **3 login roles** are authorized. Workers are employee records without login accounts.

| Capability | Administrator (`admin`) | Workshop Supervisor (`operations`) | Representative (`rep`) |
|---|---|---|---|
| Web login | YES (new devices direct per `D009`) | YES (new devices direct per `D009`) | NO (mobile app only) |
| Quotes, pricing, discounts, margins | FULL | 403 / HIDDEN | 403 / HIDDEN |
| Invoices, collections, treasury, GL | FULL | 403 / HIDDEN | 403 / HIDDEN |
| Purchases, material prices, offcut values | FULL | 403 / HIDDEN | 403 / HIDDEN |
| Payroll, advances, attendance approval | FULL | 403 / HIDDEN | 403 / HIDDEN |
| Order receipt, worker assignment, progress | FULL | YES (no money fields) | 403 / HIDDEN |
| Urgent priority toggle (`D059`) | YES (audited) | YES (audited) | 403 |
| Quality photos & approval | YES | YES | 403 |
| Cancellation & refunds | FULL | 403 | 403 |
| Assigned maintenance & GPS | FULL | 403 | Assigned records only |
| Users, settings, audit logs | FULL | 403 | 403 |

*Session invariant:* `D009` removes mandatory prior device approval; authentication, password hashing (`scrypt`), login rate limiting, device/session registration, session revocation, account suspension, and audit logging remain enforced.
