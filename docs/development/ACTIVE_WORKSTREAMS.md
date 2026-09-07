# Active House OS workstreams

| Workstream | Branch | Status | Scope | Base |
|---|---|---|---|---|
| Checkout truth + People code display | `work/checkout-people-display` | MERGED | Cloudbeds departure/turnover risk semantics; People client identity reconciliation/display | `cec875a67f63608f9cc17f2addacea3852c0598c` |
| Team wishlist v1 | `work/team-wishlist-v1` | MERGED | Financial targets + LY comparison; Special Dates/Demand Calendar; Whistle-ready Cloudbeds guest intake; Event Performance dashboard | `b28f2b505acb34b55a9b899cb179ede15ee6a64f` |
| Restore Overview + Event Command placement | `work/restore-overview-event-command` | MERGED | Restore pre-Revenue Opportunity House Overview; move special-date revenue checkpoints into Event Command | `7abce757c3a4cca619f20f2a335aa868f3b066e2` |
| People permanent code allocation guard | `work/people-code-allocation-guard` | MERGED | Server-side permanent code allocation for stale/legacy People writes; auth must reuse Person code; repair Jorge/Valentin identities | `a1d079d4fe35ae8f150310c61653d5072640a371` |
| Reporting period ranges | `work/reporting-period-ranges` | MERGED | Replace single-day report lookup with date ranges, correct financial aggregation, LY/target period comparison, Bar period totals + daily trend, and range-aware exports | `693995caa7fdfea226a596a8399c08f4df989cc9` |

This file is a lightweight coordination ledger. Before modifying a listed scope, verify the branch and current canonical HEAD.

## Canonicalization and architecture audit

`audit/canonical-architecture-v1` is isolated from baseline `303b74492d7805d602977c2b8f2dfe3a66912fae`. Canonical reference and 32-entry variance register are at `docs/canonical/` and `docs/audits/2026-09-05/`. Do not mark the broad program released while P0/P1 variances or the managed migration/rollout remain unaccepted.
