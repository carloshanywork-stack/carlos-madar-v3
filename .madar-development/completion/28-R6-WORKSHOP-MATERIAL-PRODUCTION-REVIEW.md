# R6 workshop material and production evidence

## Scoped decision review

| Decision | Evidence and remaining limits |
| --- | --- |
| D074 | Multiple components of the same material are supported by actual rectangular sheet settlement. Each placed part references an approved component. |
| D075 | One physical sheet can contain components from multiple products. The settlement posts consumption once and creates separate remainder allocations in the same transaction. The guided dialog accepts actual placements; it does not import the planner output automatically. |
| D076 | Independent rectangles become separate offcut records with source quantities and values. A later order can reserve and cut an offcut without issuing another full sheet. |
| D077 | Irregular geometry remains subject to the existing outline review. The new actual settlement accepts rectangles only; automatic polygon cutting and end-to-end irregular reuse remain open. |
| D078 | Existing material quality holds block allocation and scrap posts company loss. The focused integration regression covers hold and release. |
| D079 | Customer-owned components generate separate receipts on start and are excluded from company material issues. Service pricing remains in the quotation. |
| D085 | Actual start creates material issues. Receiving or assigning the order does not issue materials. |
| D090 | Shortages are recorded at start, with last-known cost or unknown status. Closing requires reconciliation of actual allocations. Existing shortage paths remain in place. |
| D091 | Produced excess is recorded for admin review, without modifying the invoice. |
| D092 | Delivery and quality approval require per-product quantities, approved scope mapping where necessary, and closed rework cycles. Delivery also requires reconciled material issues. |
| D093 | Each rework cycle has an independent open/close record and an admin cost review linked to a posted consumption allocation, or an explicit reason when no allocation applies. Final cost approval requires review. |

## Verification

`evidence/local-r6-regression-final.log` records 24 passing offline tests, including the synthetic in-memory mixed sheet and repeated rework journey, dashboard queries, material and offcut services, rectangular planner, existing workshop integration, and synthetic web handler interactions. The mixed sheet test verifies independent remainders, cost conservation, replay rejection, subsequent offcut use, and unchanged quotation totals. No browser visual acceptance or multi-connection concurrency test was performed.

The sheet dialog is a guided manual placement entry. Physical sheet identity beyond purchase and index, automatic planner transfer, arbitrary polygon settlement, and mapping one approved change across multiple products remain limited. Previously revalued offcut allocation differences may require manual review. No production or external integration was accessed.
