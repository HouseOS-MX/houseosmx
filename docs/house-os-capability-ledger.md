# House OS Canonical Capability Ledger

> **A CAPABILITY IS NOT DONE UNTIL:**
>
> 1. the exact tested candidate SHA is known;
> 2. it is merged into the current canonical release lineage;
> 3. the resulting merge/deployment is on Production;
> 4. Production acceptance is completed; and
> 5. this ledger marks the capability **ACTIVE / VERIFIED**.

This file is the canonical release truth for House OS. `DONE` is not a technical status. The only lifecycle statuses permitted here are `DISCOVERED`, `BUILT`, `TESTED`, `PR_OPEN`, `MERGED`, `LIVE`, `VERIFIED`, `DORMANT`, `SUPERSEDED`, `RETIRED`, and `BLOCKED`.

Evidence terms used below:

- **Observed**: read directly from current Production, Vercel, GitHub, or the current Production source tree.
- **Reconstructed**: derived from preserved branches, commits, tests, accepted phase artifacts, and merge ancestry.
- A capability is **ACTIVE_IN_PRODUCTION** only when it is present in the current Production tree. `VERIFIED` additionally requires Production acceptance evidence.
- Old phase capabilities are split by behavior. A phase or PR can therefore contain both recoverable and obsolete parts.
- Counts in this ledger count capabilities, not PRs or small UI fixes. The Phase 1 research artifact is recorded separately and is not counted as a product capability.

## A. Release rule

The rule at the top of this file is mandatory for every release. Preview acceptance, a green test suite, an open PR, a merged branch, or a successful deployment is insufficient by itself. A capability becomes `VERIFIED` only after its exact tested candidate is in the current Production lineage and Production acceptance has passed.

## B. Current Production identity

| Field | Verified value |
|---|---|
| Canonical branch | `house-os-3-11-parity` |
| Production SHA | `36ea484a166c0f79d282166a15d8d5ff89aef3df` |
| Production deployment | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` |
| Production hostname | `https://houseosmx.vercel.app` |
| Production Supabase | `ovpcjlrafcvqiholopfd` |
| Production health | HTTP 200; managed Supabase; healthy; observed storage latency 157 ms |
| Verified timestamp | `2026-09-26T17:24:49.3720631-06:00` (`America/Mexico_City`) |
| Evidence | Vercel Production project/deployment view, live `/api/health`, Production configuration audit, GitHub PR #192 merge page |

The current Production merge is PR #192. Its parents are the prior canonical lineage `6bf409f2fbe0f804bd639506d28806a1c2861098` and the tested Guest Countries candidate `88d753bb4a3f9b317287ab0555f7d19dac3f85af`. Every capability marked `LIVE` or `VERIFIED` below is present in that resulting tree; representative merge commits were also checked as ancestors of that tree.

## C. Phase 1–16 reconciliation

### Phase identity and capability reconciliation

| Phase | Capability | Original PR / branch | Tested SHA | Merged? | Production lineage? | Current status | Reconciliation class | Current equivalent / superseding system | Recovery needed? | Notes |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 / 1C | Historical Observability Audit for House Physics v0.1 | Accepted Phase 1C research artifact; no principal code branch or PR established | N/A | N/A | No runtime artifact | `RETIRED` | Research boundary, not a product capability | Phase 2 evidence boundary and the present release ledger | No | Original identity recovered from the accepted Phase 1C brief. It asked whether completed tasks produced intended guest state and completed read-only architecture/data reconnaissance. |
| 2 | Append-only House Physics observation/evidence contract | `feat/house-physics-evidence-engine`; no principal PR found | `e4ed59915c54501e17fa33b8d80bf8a4b26b9109` | No evidence | No | `DORMANT` | `DORMANT_VALID_RECOVER` | Current managed Supabase Three-S observation, signal, audit, and Requirement primitives | Yes, Package A | Recover the contract and invariants on current storage. |
| 2 | Old shared-document Physics evidence storage | `feat/house-physics-evidence-engine`; no principal PR found | `e4ed59915c54501e17fa33b8d80bf8a4b26b9109` | No evidence | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current managed Supabase tables and CAS-backed current stores | No | Restore semantics, never the old storage mechanism. |
| 2 | Old event-only machine evidence aggregator | `feat/house-physics-evidence-engine`; no principal PR found | `e4ed59915c54501e17fa33b8d80bf8a4b26b9109` | No evidence | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Domain-specific current Three-S resolvers | No | It encoded an event-only boundary that no longer matches House truth. |
| 3 | Governed proposition registry | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `DORMANT` | `DORMANT_VALID_RECOVER` | No current full Physics equivalent; current Standards supply governance primitives | Yes, Package A | Recover stable proposition identity and governance only. |
| 3 | Immutable proposition versions | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `DORMANT` | `DORMANT_VALID_RECOVER` | Current Standard/version and audit patterns | Yes, Package A | Keep historical interpretations bound to their original version. |
| 3 | Intended-state / open-question separation | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `DORMANT` | `DORMANT_VALID_RECOVER` | Current Overall House Condition and governed Requirements are partial analogues | Yes, Package A | Preserve the semantic boundary. |
| 3 | Physics UI, history, and governance | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `DORMANT` | `DORMANT_VALID_RECOVER` | No current full equivalent | Yes, Package A | Rebuild against current authorization and storage. |
| 3 | Old shared-document registry storage | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current managed Supabase governance tables | No | Do not revive the old registry document. |
| 3 | Read-time auto-seeding | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Explicit governed bootstrap/apply flows | No | Reads must not create canonical knowledge. |
| 3 | Seeded proposition content import | `feat/house-physics-registry`; no principal PR found | `1128444a42d3d7014fa263ef13300edcff3235de` | No evidence | No | `BLOCKED` | `NEEDS_HUMAN_DECISION` | Future governed import, if approved | Decision required | Content must be reviewed before any future import. |
| 4 | Provenance, conflict, and missing-evidence rules | `feat/atlas-context-builder`; no principal PR found | `99c95629113035c759a2f6e068ef11cd25ea682b` | No evidence | No | `DORMANT` | `DORMANT_VALID_RECOVER` | Current Three-S provenance/freshness and `UNKNOWN`/`INCOMPLETE` semantics | Yes, Package A | Recover rules, not the old context service. |
| 4 | Old Atlas context page/service | `feat/atlas-context-builder`; no principal PR found | `99c95629113035c759a2f6e068ef11cd25ea682b` | No evidence | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current private Owner Atlas interface and direct typed current-state reads | No | Rebuild any future context view from current architecture. |
| 5 | Old separate typed-tool endpoint | `feat/atlas-typed-tool-layer`; no principal PR found | `4cc0ae0d27d5bed7eb33248ef7e5d517b68d3abb` | No evidence | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current private Atlas tools and authenticated current APIs | No | The separate endpoint would duplicate the current tool boundary. |
| 6 | Deterministic claim and failure semantics | PR #139; `feat/atlas-live-shadow-mode` based on `feat/atlas-typed-tool-layer` | `92bbbcf80150c160307b69fc55306e424974ee83` | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current typed failures and provenance rules are partial equivalents | Yes, Package A | Recover deterministic semantics independently of Shadow UI. |
| 6 | Old Live Shadow page/store | PR #139; `feat/atlas-live-shadow-mode` based on `feat/atlas-typed-tool-layer` | `92bbbcf80150c160307b69fc55306e424974ee83` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current private Atlas interface and canonical operational stores | No | Do not restore a parallel shadow store. |
| 7 | Old model-provider wrapper | PR #140; `feat/atlas-model-backed` based on Phase 6 | `67acd196b9c4434252f490d9d86b4445a9ba8bb6` | No | No | `PR_OPEN` | `SUPERSEDED_BY_CURRENT_ARCHITECTURE` | Current private Atlas model/tool implementation | No | Preserve no provider wrapper from the stacked branch. |
| 8 | Time-T replay and hindsight exclusion | PR #144; `feat/atlas-replay-evaluation` based on Phase 7 | `80e6aadd27eaaf249c4735531363533c3830ff9c` (implementation `f665e7c`) | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current audit history supplies inputs but no full replay evaluator | Yes, Package A | Recover deterministic time-bounded evaluation. |
| 8 | Preview-only replay routes | PR #144; `feat/atlas-replay-evaluation` based on Phase 7 | `80e6aadd27eaaf249c4735531363533c3830ff9c` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Future authenticated current-lineage evaluation route, if needed | No | Do not restore Preview-era QA routing. |
| 9 | Governed reasoning contract | PR #146; `feat/atlas-reasoning-contract` based on Phase 8 | `a3f239fba548ac7d244790878328c63c3d6c3ca3` (implementation `d4ae3de`) | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current private Atlas tool authority plus current governance primitives | Yes, Package A | Recover evidence/claim/authority boundaries. |
| 9 | Acceptance-auth, isolated-acceptance, and QA routes | PR #146; `feat/atlas-reasoning-contract` based on Phase 8 | `a3f239fba548ac7d244790878328c63c3d6c3ca3` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current role policy and standard isolated acceptance procedure | No | Test-only bypasses must not return. |
| 10 | Human-approved action proposal contract | PR #147; `feat/atlas-human-approved-actions` based on Phase 9 | `deeaa2a8e469b7b9bcfca8ded8fee070d036a82d` (implementation `6e2bc98`) | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current canonical Requirements and explicit apply approvals are partial equivalents | Yes, Package B | Recover proposal/approval semantics on canonical actions. |
| 10 | Duplicate action store | PR #147; `feat/atlas-human-approved-actions` based on Phase 9 | `deeaa2a8e469b7b9bcfca8ded8fee070d036a82d` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Canonical Requirements and domain execution stores | No | No parallel action ledger. |
| 10 | Synthetic acceptance action adapter | PR #147; `feat/atlas-human-approved-actions` based on Phase 9 | `deeaa2a8e469b7b9bcfca8ded8fee070d036a82d` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Current bounded acceptance fixtures | No | Do not restore Product code that exists only to fake acceptance. |
| 11 | Verification lifecycle semantics | PR #149; `feat/atlas-verification-engine` based on Phase 10 | `37bb5a99f3e214718e57690ce8425d9346d21ba1` | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current Requirement evidence/verification states and Guest verification queue | Yes, Package B | Recover lifecycle semantics without a second verification store. |
| 11 | Duplicate verification store | PR #149; `feat/atlas-verification-engine` based on Phase 10 | `37bb5a99f3e214718e57690ce8425d9346d21ba1` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Canonical Requirement evidence and operational events | No | No parallel verification truth. |
| 12 | Physics evidence learning | PR #151; `feat/atlas-physics-learning` based on Phase 11 | `f2ce3214841cda9bbc64e2cc28f620b6a8e3ed9c` | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current immutable evidence and audit history | Yes, Package B | Learning must propose; it must not silently rewrite governance. |
| 13 | Governed Physics revision/versioning | PR #153; `feat/atlas-physics-revision` based on Phase 12 | `cc5526e761eb51c0167bfa7af553a3abcf5ae90a` | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current Standard versioning/governance patterns | Yes, Package B | Recover immutable history and explicit Owner governance. |
| 14 | Phase 14 synthetic automation implementation | PR #154; `feat/atlas-limited-automation` based on Phase 13 | `65e73f86cc115715cab5a76c2610b1156856686b` | No | No | `PR_OPEN` | `OBSOLETE_DO_NOT_RESTORE` | None | No | Synthetic Product automation is not current House truth. |
| 14 | Future bounded Physics automation | PR #154; `feat/atlas-limited-automation` based on Phase 13 | `65e73f86cc115715cab5a76c2610b1156856686b` | No | No | `BLOCKED` | `NEEDS_HUMAN_DECISION` | Future explicitly governed capability, if desired | Decision required | Decide desired scope before any design or recovery. |
| 15 | Property/domain lineage concepts | PR #155; `feat/atlas-multi-domain` based on Phase 14 | `f0048cb14f78f4364a0a6ff5fba18d93c7a3a425` | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current property IDs, domain-specific Three-S Signals, and Requirement subjects | Yes, Package C | Recover stable lineage identifiers and boundaries. |
| 15 | Keyword domain routing / placeholder Physics IDs | PR #155; `feat/atlas-multi-domain` based on Phase 14 | `f0048cb14f78f4364a0a6ff5fba18d93c7a3a425` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | Typed domain identity and canonical IDs | No | Do not infer governance by keywords or placeholder IDs. |
| 15 | Broader multi-domain Physics scope | PR #155; `feat/atlas-multi-domain` based on Phase 14 | `f0048cb14f78f4364a0a6ff5fba18d93c7a3a425` | No | No | `BLOCKED` | `NEEDS_HUMAN_DECISION` | Future roadmap decision | Decision required | Decide domains and governance before implementation. |
| 16 | Useful integrated safety invariant tests | PR #156; `feat/atlas-integrated-system` based on Phase 15 | `81593fa1b8f6088ad0627ac6f663c77e928c8df2` | No | No | `PR_OPEN` | `DORMANT_VALID_RECOVER` | Current suites cover newer subsystems but not this full invariant set | Yes, Package C | Port assertions to current architecture; do not port obsolete fixtures. |
| 16 | Descriptive runtime manifest as a Product subsystem | PR #156; `feat/atlas-integrated-system` based on Phase 15 | `81593fa1b8f6088ad0627ac6f663c77e928c8df2` | No | No | `SUPERSEDED` | `OBSOLETE_DO_NOT_RESTORE` | This ledger plus current runtime truth | No | Documentation must not masquerade as a runtime subsystem. |

### Open Atlas / Physics stacked PRs

All eleven PRs were directly verified as open and unmerged. None was changed, closed, or merged during this audit.

| PR | State | Merged? | Base branch | Head branch | Recovery classification |
|---|---|---|---|---|---|
| #139 | OPEN | No | `feat/atlas-typed-tool-layer` | `feat/atlas-live-shadow-mode` | Mixed: recover deterministic claim/failure semantics; do not restore Shadow UI/store |
| #140 | OPEN | No | `feat/atlas-live-shadow-mode` | `feat/atlas-model-backed` | Superseded by current model/tool architecture |
| #144 | OPEN | No | `feat/atlas-model-backed` | `feat/atlas-replay-evaluation` | Mixed: recover time-T replay; do not restore Preview QA routes |
| #146 | OPEN | No | `feat/atlas-replay-evaluation` | `feat/atlas-reasoning-contract` | Mixed: recover governed reasoning; do not restore acceptance-auth routes |
| #147 | OPEN | No | `feat/atlas-reasoning-contract` | `feat/atlas-human-approved-actions` | Mixed: recover proposal contract; do not restore duplicate/synthetic action infrastructure |
| #149 | OPEN | No | `feat/atlas-human-approved-actions` | `feat/atlas-verification-engine` | Mixed: recover verification semantics; do not restore duplicate verification storage |
| #151 | OPEN | No | `feat/atlas-verification-engine` | `feat/atlas-physics-learning` | Recover learning semantics on current storage |
| #153 | OPEN | No | `feat/atlas-physics-learning` | `feat/atlas-physics-revision` | Recover governed revision/version semantics |
| #154 | OPEN | No | `feat/atlas-physics-revision` | `feat/atlas-limited-automation` | Do not restore implementation; future automation requires a human decision |
| #155 | OPEN | No | `feat/atlas-limited-automation` | `feat/atlas-multi-domain` | Mixed: recover lineage concepts; do not restore keyword routing/placeholders; scope requires decision |
| #156 | OPEN | No | `feat/atlas-multi-domain` | `feat/atlas-integrated-system` | Mixed: port useful invariant tests; do not restore runtime manifest subsystem |

## D. Current Production capability ledger

All rows below are classified `ACTIVE_IN_PRODUCTION`. `VERIFIED` means both current-lineage presence and Production acceptance are supported. `LIVE` means the code is in current Production but a current full acceptance statement would overclaim the available evidence.

| Capability | Status | PR | Candidate SHA | Merge SHA | Production deployment | Production verified? | Last verified | Notes |
|---|---|---|---|---|---|---|---|---|
| Managed Supabase storage and resilient core reads | `VERIFIED` | #109 | `d93c65a2ff796d96bf26ea1db649af7ec9af0975` | `c0bfcff7497e05e214e87e9c26d51e6cc0dfe7ce` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Live health returned managed Supabase healthy. |
| Authentication, sessions, and role/property permissions | `VERIFIED` | #71 | `e43f5522741adb4399315c3525e771ef6288e3bf` | `76c976ced614541375919c92252e37be1b971632` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Current Owner/GM/Reception policy and managed sessions are in lineage. |
| Canonical Requirements lifecycle, terminalization, rollover, pagination, and complete counts | `VERIFIED` | #84, #167, #168, #170 | latest `b82970f7197d86a4abce0ef178e919de2dfa1c69` | latest `00c8ab938d1b66650fa1d8e0dde282d785af6ce3` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Current obligation truth, audit history, deterministic closures, and complete counts are in lineage. |
| Overview / Overall House Condition | `VERIFIED` | #177, #191 | latest `ac2701d95a7104f932f34ba5313ff73a7a8f1588` | latest `6bf409f2fbe0f804bd639506d28806a1c2861098` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Current truth semantics and reliability recovery are in the Production parent of PR #192. |
| Guest Intelligence | `LIVE` | #117 | `0195e4bf535cf6db3abdb35bb4d66d8578a309a0` | `48fac6991d27ac4db8da81d9442a107fbae77e09` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Present in current lineage; no fresh end-to-end provider-backed acceptance was repeated in this audit. |
| Guest Countries / House Makeup | `VERIFIED` | #192 | `88d753bb4a3f9b317287ab0555f7d19dac3f85af` | `36ea484a166c0f79d282166a15d8d5ff89aef3df` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Current Production release; residence-country makeup remains separate from nationality semantics. |
| Rooms / bed state after checkout | `VERIFIED` | #163 | `b2b51f674495f6273d7fcf42377da0190f0373ed` | `7bf98211554ac3eca949f469f779f57452a8515a` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Canonical guest/readiness/inventory axes remain separate. |
| Housekeeping reconciliation, current-state rebuild, and governance | `VERIFIED` | #169, #174, #176 | latest `d5bcda459ae44eed1bd3c7f07f0dd9743d058b93` | latest `70337c6a10ae2dd0e2817d5a807dd6d31fe60c6b` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Governed stayover/turnover Requirements and deterministic rebuild are in lineage. |
| Bar operations and selected-period report reconciliation | `VERIFIED` | #148 | `59daa5d02e78cf9bf812e8952afbe5978285a6b6` | `f10e998381173ff537e67c54cd86b24eebedb95f` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Dashboard/report population reconciliation is in current lineage. |
| Event Builder / Event Command / results / debrief / action readiness | `VERIFIED` | #137, #159–#165 | latest `8aa0b45c3758a59b23304797de37359cd39bbf7c` | latest `ec498fc071bdf2006b42aefab33cce7850916db0` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Overview, Day Sheet, Results, Debrief, ownership, and readiness releases are in lineage. |
| Scheduler weekly roster, tape chart, and fixed department contract | `VERIFIED` | #141, #143 | latest `d3aa05089fd74c1e9bc48e96b809c63a7d948ca7` | latest `31eb038a1c6b67254eac22be9e344676644e2f03` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Single canonical Schedule; fixed All House / Front Desk / Bar / Housekeeping contract. |
| Money and financial controls | `VERIFIED` | #85 | `1ba87215e2abf433c43a4cfd9dcf4f9ae8a3396f` | `2a3c84a9a1be587d38fbcc4cbabe966a9ee82f3e` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Current financial controls are present in canonical lineage. |
| Daily Brief and explicit exception state | `VERIFIED` | #64, #164 | latest `000366dea9c23625e716442c637513a6ba042472` | latest `98e2f66313cc47a0f5ed3efe01c747225a04aa65` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Explicit exception semantics are in lineage. |
| Atlas current private Owner interface | `LIVE` | #8 | `9f0ce5c3627bc078d92b71bf8955dd12990ecc76` | `bf670ea27356b9c343f688ca652c14568288f776` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Current private Owner capability is live; it is not evidence that old Phase 2–16 Physics is live. |
| Three-S: DOB / Check-in | `VERIFIED` | #178 | `8893ab80904e418b38af1b243e1f37dd8e390ce4` | `843c16f5d6afa13be8ec5a442e610076723024e3` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Live read confirmed canonical Standard/device and current evaluation; source was `INCOMPLETE`, represented truthfully. |
| Three-S: Turnover / Housekeeping | `VERIFIED` | #179 | `7627a95e94b27a8b15881f621709b6e5d4448503` | `30722bf1eda173073966df593555376983a600eb` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Live complete source and governed turnover evaluation observed. |
| Three-S: Nationality / Citizenship | `VERIFIED` | #184 | `e904e301f228ee5ecc8388cc0b773fa62e6a040b` | `e5708d851a3981771a357879d9889e04bc916c34` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Explicit nationality/citizenship only; residence is not nationality. Latest source was incomplete and reported as such. |
| Three-S: Bar Revenue Pace | `VERIFIED` | #185, #186 | latest `00db201072fd25238917a6f0b5e6c75fac964d67` | latest `910a535e31aca8219d1feb1e691fcf6a8b976e38` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Live Parrot source, Standard, device, signal, and weekly context observed. |
| Three-S: Event Readiness | `VERIFIED` | #187 | `0f7ec6659cbe3f57c0f571157a3b4dad41edf96c` | `9eb66c74594e2c246a2f71c88973fc19ac10a492` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Canonical device is active; current read had no eligible event and created nothing. Authority remains the pinned Activity Standard or approved execution brief. |
| Three-S: Future Occupancy Response | `VERIFIED` | #188 | `9b50c9689b833a38d6b3d5bac3203ea6beb30a6c` | `0ac904cf5fda6b24cbe6e8325266b370171a76b6` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Live T-1 through T-4 evaluation and canonical signals observed without writes. |
| Three-S: Birthday Activation | `LIVE` | #189, #190 | latest `e0b7f79470909894a933819f189c84e2cf54512c` | latest `c675d51426c64a2dca08bb771df6d3918ad20c84` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Code and storage fix are live, but the current dry run returned `activated:false`; canonical Standard/device/bootstrap is not currently active. |
| Guest Consequence Verification Queue | `VERIFIED` | #173 | `c3fd33bf31c9eb9731cb2e64b6b82762c3173c85` | `db6429d5d54aeea0e3e574459a3685101621ae4b` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Canonical verification queue is in Production lineage. |
| Front Desk handover actionability | `LIVE` | #89 | `eda3601d7d7bad293bffa1d1ec6f4918b55f5dfc` | `9f2df60a0ff380751d8a4513c4b942d412a0c6d0` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Present in lineage; no fresh operator acceptance was repeated here. |
| Maintenance assignment and operational layout | `LIVE` | #116 | `80d9172d91bd01b99dca188b29f98d28e77f082b` | `8a8792935d4870d480c27b2f4441744feba303c5` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Present in lineage; no fresh operator acceptance was repeated here. |
| Reputation / Hostelworld weekly synchronization | `LIVE` | #105 | `e9f5ee5dbade4da1bb182e7db18202a0032e3dec` | `15f73d3c854c572ffa13b4375b71ccf45fcd8bb7` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Present in lineage; provider-backed acceptance was not repeated here. |
| Historical financial/reporting benchmarks | `LIVE` | #86 | `031e9b2d5a49dc242a0a184b735168ea97ca5020` | `c86c946158bfcf2953d9ff68d58583ef00bcbd1d` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | NO | 2026-09-26 | Present in lineage; no fresh full report acceptance was repeated here. |
| Guest conduct and safety controls | `VERIFIED` | #110 | `3698b84eb39761dc58cdcaf15252691f2b56d2c5` | `75a34de6f26b1b826db0136b36c5af8664575a0f` | `dpl_DLNkNKUAc82FiXv5E53Uj8xoSSyz` | YES | 2026-09-26 | Current conduct/safety capability and authorization are in canonical lineage. |

### Current Three-S state

This table records read-only Production evidence. No bootstrap or apply operation was run during this audit.

| Three-S capability | Canonical Standard | Canonical device / signal state | Production status | Last verified evidence |
|---|---|---|---|---|
| DOB / Check-in | `std-frontdesk-dob-capture` v1 exists | Device `cloudbeds-pms-guest-profile`; signal `dob-capture-coverage`; canonical objects exist | `VERIFIED` | 2026-09-26 dry run: 99 eligible, 59 determinable/present, 0 missing, 40 unknown; freshness `INCOMPLETE`; no apply |
| Turnover / Housekeeping | `std-cloudbeds-turnover` v1 exists | Device `cloudbeds-turnover-readiness`; signal `turnover-readiness` | `VERIFIED` | 2026-09-26 live/complete source: 13 eligible, 12 cleaning required, 1 awaiting verification; no apply |
| Nationality / Citizenship | `std-frontdesk-nationality-capture` v1 exists | Device `cloudbeds-pms-guest-nationality`; signal `nationality-capture-coverage` | `VERIFIED` | 2026-09-26: 99 eligible, 67 resolved/missing, 32 unresolved/unknown, 0 known, 0 conflict; source incomplete; no Guest writes |
| Bar Revenue Pace | `std-bar-revenue-pace` v1 exists | Device `parrot-bar-revenue-pace`; signal `bar-revenue-pace` | `VERIFIED` | 2026-09-26 live/complete source: MX$1,530 at `BEFORE`, `ON_PACE`, weekly context 6/6; no apply |
| Event Readiness | Governing authority is the pinned Activity Standard or approved execution brief; no duplicate Three-S Standard | Device `houseos-event-execution-readiness`; per-occurrence `event-readiness:*` signals | `VERIFIED` | 2026-09-26: device active, no current eligible event, no observation/signal/audit/Requirement mutation |
| Future Occupancy Response | `std-future-occupancy-threshold` v1 exists | Device `cloudbeds-future-occupancy`; per-date `occupancy-threshold:*` signals | `VERIFIED` | 2026-09-26: T-1 73.28%, T-2 60.34%, T-3 61.21%, T-4 not enforceable; no apply |
| Birthday Activation | `std-guest-birthday-activation` is defined in Product code but absent from current canonical bootstrap | Device `cloudbeds-birthday-activation` and occurrence signal were proposed, not present | `LIVE` | 2026-09-26 dry run: `activated:false`, one `BIRTHDAY_SOURCE_INCOMPLETE` evaluation, six canonical creates proposed, no apply |

## E. Dormant recovery register

Only `DORMANT_VALID_RECOVER` capabilities appear here. Priority is relative within a future, separately approved recovery program.

| Capability | Source branch / commit | Current dependency | Intended recovery package | Priority | Do-not-restore notes |
|---|---|---|---|---|---|
| Append-only Physics observation/evidence contract | Phase 2 / `e4ed5991` | Managed Supabase evidence primitives | Package A — evidence foundation | P0 | No shared-document storage; no event-only aggregator |
| Governed proposition registry | Phase 3 / `1128444a` | Current auth, managed storage, Standard governance | Package A — governed registry | P0 | No read-time seed |
| Immutable proposition versions | Phase 3 / `1128444a` | Governed registry and audit events | Package A — governed registry | P0 | Never rewrite historical statements or interpretations |
| Intended-state / open-question separation | Phase 3 / `1128444a` | Overall House Condition and governed registry | Package A — semantics | P1 | Do not turn open questions into propositions automatically |
| Physics UI/history/governance | Phase 3 / `1128444a` | Current private Owner access and current UI system | Package A — governed UI | P1 | Do not revive the old standalone storage/page architecture |
| Provenance/conflict/missing-evidence rules | Phase 4 / `99c95629` | Three-S freshness/provenance and canonical source truth | Package A — evidence semantics | P0 | No old Atlas context page |
| Deterministic claim/failure semantics | Phase 6 / `92bbbcf8` | Current typed APIs/tools | Package A — reasoning inputs | P0 | No Live Shadow store |
| Time-T replay/hindsight exclusion | Phase 8 / `80e6aadd` | Immutable evidence history | Package A — evaluation | P1 | No Preview-only route |
| Governed reasoning contract | Phase 9 / `a3f239fb` | Current Atlas tool authority and registry | Package A — reasoning boundary | P0 | No acceptance-auth bypass |
| Human-approved action proposal contract | Phase 10 / `deeaa2a8` | Canonical Requirements/actions and role policy | Package B — action governance | P1 | No duplicate action store or synthetic adapter |
| Verification lifecycle semantics | Phase 11 / `37bb5a99` | Canonical Requirement evidence and verification queue | Package B — verification | P1 | No duplicate verification store |
| Physics evidence learning | Phase 12 / `f2ce3214` | Immutable evidence/classification history | Package B — learning | P2 | Learning proposes; it never silently changes governed truth |
| Governed Physics revision/versioning | Phase 13 / `cc5526e7` | Registry, versions, Owner governance | Package B — revision | P2 | No historical rewrite or automatic publication |
| Property/domain lineage concepts | Phase 15 / `f0048cb1` | Canonical property/domain/subject IDs | Package C — multi-domain lineage | P2 | No keyword routing or placeholder IDs |
| Useful integrated safety invariant tests | Phase 16 / `81593fa1` | Recovered Packages A/B and current test framework | Package C — invariant validation | P2 | Port assertions only; do not port obsolete fixtures or manifest subsystem |

## F. Superseded / do-not-restore register

| Obsolete component | Original phase | Current replacement | Status | Direction |
|---|---|---|---|---|
| Old shared-document Physics evidence storage | 2 | Managed Supabase evidence primitives | `SUPERSEDED` | **DO NOT RESTORE** |
| Old event-only machine evidence aggregator | 2 | Domain-specific Three-S resolvers | `SUPERSEDED` | **DO NOT RESTORE** |
| Old shared-document Physics registry storage | 3 | Managed governed storage | `SUPERSEDED` | **DO NOT RESTORE** |
| Read-time auto-seeding | 3 | Explicit dry-run/apply governance | `RETIRED` | **DO NOT RESTORE** |
| Old Atlas context page/service | 4 | Current private Atlas and typed current-state reads | `SUPERSEDED` | **DO NOT RESTORE** |
| Old separate typed-tool endpoint | 5 | Current Atlas tools and authenticated APIs | `SUPERSEDED` | **DO NOT RESTORE** |
| Old Live Shadow page/store | 6 | Current private Atlas and canonical stores | `SUPERSEDED` | **DO NOT RESTORE** |
| Old model-provider wrapper | 7 | Current Atlas model/tool implementation | `SUPERSEDED` | **DO NOT RESTORE** |
| Preview-only replay routes | 8 | Future governed evaluator, if approved | `RETIRED` | **DO NOT RESTORE** |
| Acceptance-auth / isolated-acceptance / QA routes | 9 | Current role policy and isolated acceptance procedure | `RETIRED` | **DO NOT RESTORE** |
| Duplicate action store | 10 | Canonical Requirements/domain execution stores | `SUPERSEDED` | **DO NOT RESTORE** |
| Synthetic acceptance action adapter | 10 | Bounded external acceptance fixtures | `RETIRED` | **DO NOT RESTORE** |
| Duplicate verification store | 11 | Canonical Requirement evidence/operational events | `SUPERSEDED` | **DO NOT RESTORE** |
| Phase 14 synthetic automation implementation | 14 | None; future automation needs a new decision | `RETIRED` | **DO NOT RESTORE** |
| Phase 15 keyword domain routing / placeholder Physics IDs | 15 | Typed canonical domain and subject identity | `SUPERSEDED` | **DO NOT RESTORE** |
| Phase 16 descriptive runtime manifest as a Product subsystem | 16 | This ledger plus live runtime evidence | `RETIRED` | **DO NOT RESTORE** |

## Reconciliation totals and unresolved decisions

| Measure | Count | Interpretation |
|---|---:|---|
| Active Production capabilities | 27 | 20 `VERIFIED`; 7 `LIVE` with an explicitly documented current acceptance limitation |
| `DORMANT_VALID_RECOVER` capabilities | 15 | Recovery requires a separate approved package; no recovery occurred here |
| `SUPERSEDED` / `RETIRED` product capabilities | 16 | Phase 1 research is separately `RETIRED` and excluded from this product-capability count |
| `NEEDS_HUMAN_DECISION` capabilities | 3 | Seeded proposition content, future bounded automation, broader multi-domain scope |
| Open stacked Atlas / Physics PRs | 11 | #139, #140, #144, #146, #147, #149, #151, #153, #154, #155, #156 |

The current evidence supports no feature recovery action in this task. Package A has not started. No dormant branch or PR is authorized for merge by this ledger.
