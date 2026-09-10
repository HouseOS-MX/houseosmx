# Historical comparison readiness

The imported Apapacho workbook is historical reference evidence. It does not replace Cloudbeds, Parrot, Payments or Cash and it does not establish profit, earned room revenue, complete expenses, accounting reconciliation, a budget or a current variance.

The canonical inventory is **7 direct historical measures + 2 derived historical measures = 9 supported historical-reference measures**. The seven direct measures are Reception Ban Bajio, Reception Mercado Pago, Reception cash, Reception reported net Mercado Pago, Bar reported iZettle gross, Bar reported iZettle net and Bar reported cash. The two derived measures are Reception collections (the three listed Reception channels) and Bar receipts (listed iZettle gross plus Bar cash). Derived measures preserve missing and conflict states from their inputs.

## Authoritative historical-source inventory

| Measure | Historical authority now available | Coverage and definition | Current authority | Readiness |
| --- | --- | --- | --- | --- |
| Occupancy | Cloudbeds Daily Financial / reporting facts retrieved for a selected service date and stored in the canonical financial daily scope | Coverage exists only for dates successfully returned and checkpointed. It is reporting occupancy, distinct from live PMS occupancy. The imported workbook contains no occupancy series. | The same Cloudbeds reporting source | Comparison-ready only inside the existing Cloudbeds/Parrot Financial Report when both periods are complete |
| Bed / room revenue | Cloudbeds Daily Financial `roomRevenue` retrieved for a selected service date and stored in the canonical financial daily scope | Earned room revenue on the Cloudbeds reporting service-date basis. The imported workbook contains no bed or room-revenue series. | The same Cloudbeds reporting source | Comparison-ready only inside the existing Cloudbeds/Parrot Financial Report when both periods are complete |
| Total revenue | Cloudbeds Daily Financial `totalRevenue`, plus Parrot POS revenue in the separate combined Financial Report where source coverage is complete | Cloudbeds and Parrot retain separate source statuses. The imported workbook contains collections/receipts, not a complete total-revenue series. | Cloudbeds reporting and Parrot POS | Comparison-ready only in the separate Financial Report; the workbook must not replace it |
| Cash collected | Imported Reception cash (column D) and Bar cash (column AK), by stated 2025 workbook calendar date | Reception and Bar are separate. Coverage is 35 imported dates, with unknown/conflicting values retained. No occupancy, stay-date, or accounting basis is implied. | Cloudbeds Accounting has property-wide payment-code/channel facts; Parrot's current projection has no authoritative cash-tender split | Not comparison-ready |

Forecast inputs remain configurable. The economic floor remains an unvalidated policy value until supported by an established cost basis.

## Reception collections bridge assessment

The first candidate is the workbook's derived Reception collections measure: Terminal Ban Bajio (B) + Terminal Mercado Pago (C) + Reception cash (D). It is calculated only when all three source cells are known and nonconflicting.

Source evidence establishes the following:

- The imported measure is gross collected money by workbook calendar date, not earned stay revenue.
- The gross total uses B + C + D. Net processor columns F and G are excluded from this gross total.
- The direct daily rows show Mercado Pago deductions around the displayed 2.89% rate, but the source contains other percentage claims and conflicting summary/formula evidence. These values do not establish an authoritative settlement rule.
- Refund entries exist in separate expense lists. The source does not establish that refunds or voids were netted into B, C or D.
- The workbook does not establish whether its day label means terminal batch date, payment transaction time, bank settlement date, or another closing cutoff beyond Mario's confirmation that these are collections recorded for that calendar day.
- The workbook does not prove that B + C + D includes every Reception collection channel. Other raw summary labels, including Bxnk, are preserved as evidence but are not daily benchmark inputs.

Cloudbeds Accounting provides immutable posted payment, refund and void transactions. House OS can distinguish generic payments, cash, bank transfer and card codes and can query transaction time in the Mexico City calendar-day window. The current historical benchmark projection, however, does not establish processor-level Mercado Pago versus Ban Bajio coverage, exact inclusion of deposits/other payment codes, or equivalence between the workbook's gross terminal totals and Cloudbeds refund/void handling.

Therefore the Reception collections comparison remains `NOT_COMPARISON_READY`. A complete bridge requires evidence for all of these conditions:

1. Map every workbook channel in B/C/D to authoritative Cloudbeds payment codes or payment-method identifiers, including Mercado Pago versus Ban Bajio.
2. Prove whether deposits and generic/other payment codes belong in the workbook measure.
3. Prove the Mexico City calendar cutoff is transaction time rather than service date or settlement date.
4. Define how refunds and voids affect the comparable gross collection figure.
5. Confirm that processor fees and settlement timing are excluded from gross collections, or define a separate net-settlement comparison.
6. Require complete paginated source coverage for every requested day.

Until all six conditions are established, the historical value may be shown but the current value, difference and interpretation remain unavailable.

| Historical measure | Workbook basis | Current candidate | Basis gap | Status |
| --- | --- | --- | --- | --- |
| Reception Mercado Pago collections | Column C, recorded by workbook calendar date; gross/net, refund, void and settlement treatment not established | Cloudbeds Accounting payment ledger | Current series combines payment channels and includes posted refund/void entries by service date | NOT_COMPARISON_READY |
| Reception cash collections | Column D, recorded cash collections by workbook calendar date | Cloudbeds Accounting payment ledger | No authoritative current cash-only daily projection with matching cutoff/inclusions | NOT_COMPARISON_READY |
| Reception Ban Bajio collections | Column B, recorded bank-card collections by workbook calendar date | Cloudbeds Accounting payment ledger | No authoritative current Ban Bajio-only daily projection | NOT_COMPARISON_READY |
| Reception reported net Mercado Pago | Column G, workbook-reported net value; fee/adjustment formula not established | None | Cloudbeds exposes posted collection ledger facts, not Mercado Pago settlement net | NOT_COMPARISON_READY |
| Bar reported iZettle gross | Column AH, iZettle gross by workbook calendar date | Parrot finished-order `grossSales` | Parrot covers all tenders and derives gross from POS orders; workbook field is processor/channel reporting | NOT_COMPARISON_READY |
| Bar reported iZettle net | Column AI, iZettle net by workbook calendar date | Parrot finished-order `revenue` | Parrot is net sales after order discounts across tenders, not processor settlement net | NOT_COMPARISON_READY |
| Bar reported cash | Column AK, cash receipts by workbook calendar date | None | Current Parrot projection has no authoritative cash-tender split | NOT_COMPARISON_READY |
| Reception collections: listed card + cash | Derived only when B + C + D are all known and nonconflicting | Cloudbeds Accounting `collected` | Current series covers all posted payment/refund/void entries and channels by service date; channel set and historical cutoff/refund treatment are unproven | NOT_COMPARISON_READY |
| Bar receipts: listed iZettle + cash | Derived only when AH + AK are both known and nonconflicting | Parrot gross or net sales | Historical receipts and POS sales have different channel, discount, refund and timing semantics | NOT_COMPARISON_READY |

## Required bridges

- Reception: document the workbook day cutoff and refund/void treatment, then expose current daily collections by the exact same channel set and rules.
- Bar: establish whether iZettle fields represent processor settlement, card sales, fees or deposits; add authoritative Parrot tender/refund coverage before mapping cash/card components.
- Every bridge must compare Mexico City calendar dates consistently and require complete coverage. Similar labels are insufficient.

Until a bridge is proven, House OS keeps the historical value available and current value, difference and interpretation unavailable. The separate Cloudbeds/Parrot Financial Report retains its existing authoritative same-period comparisons.
