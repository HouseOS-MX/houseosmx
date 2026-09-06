# Hotel-day rehearsal fixes

Scope: the Owner-authorized isolated Preview on `audit/canonical-architecture-v1`, based on `4a130731d8b29c5c24cad799f7e4b25439a813b8`. Production release remains a separate decision.

## Problem and behavior

The hotel-day browser rehearsal found that ordinary staff could not read published operating plans, several saves appeared successful before acknowledgment, Bar issue shortcuts did not create operational work, and generic reports omitted maintenance and event outcomes. Missing upstream credentials also prevented a safe guest/room rehearsal and left the morning brief showing a misleading time-only explanation.

| Area | Behavior after this change | Authority and source |
| --- | --- | --- |
| Staff access | Published shifts, event work and relevant handovers are readable without granting Tools administration. | Resolved individual permissions and property guard; minimized server projection. |
| Saves and people | Explicit commands are serialized in the current session, failures retain inputs, person changes require an acknowledged canonical command, and exhausted permanent codes no longer break directory reads. | Existing managed transactions, conflict checks and immutable person identity. |
| Maintenance | Named ownership, outcome and dated commitment survive projection; a distinct authenticated verifier records the actual inspection result. | Server actor/time stamps; published applicable media requirements cannot be satisfied by a note alone. |
| Events | Plan edits preserve concurrent execution results; publication commits the plan, calendar and marketing drafts together. | Existing Tools transaction and permanent event history; no outbound marketing messages. |
| Bar | Guest, Maintenance, Stock and Safety forms create real recorded follow-up and return a receipt. | Canonical Guest Care, Tools maintenance, or an atomic exception/Requirement/event transaction. No purchase, payment or inventory adjustment. |
| Reports | Maintenance, requirements, guest care, exceptions, event results, department work and shifts appear in the relevant report; exports use that same generated model. | Retained server records; missing and bounded sources are explicit. Weekly report is a current retained snapshot, not reconstructed history. |
| Daily brief | Published bespoke department work includes Cleaning and Night; absent publication has a source/window explanation. Reading the published record does not mutate it. | Normal morning process remains the publisher and retains the fresh post-07:00 source gate. |
| Rehearsal | Owner can select fictional occupied/departed/arrival and stale/missing source phases, run the normal morning process, and disable the feed. | Exact isolated Supabase URL/ref, Vercel Preview, persisted DEVELOPMENT mode, property, Owner authorization and four-hour expiry. Client-supplied guest/room/brief facts are not accepted. |

## Validation and acceptance boundary

Local validation: 562 regression tests passed, followed by five additional Owner-control tests; TypeScript and optimized Next.js build passed; all six existing Chromium browser scenarios passed. The build has existing CSS compatibility warnings. Transaction-suite cleanup now closes its SQLite connection on Windows.

The added source tests exercise the actual canonical adapters, turnover mapper and normal immutable brief publisher: occupied work stays held, confirmed checkout releases the mapped bed, renewed occupancy cannot release cleaning, stale/missing sources withhold publication, and retained briefs preserve fictional-source provenance after fixture shutdown.

No database migration, Production environment change or dependency upgrade is included. GitHub CI and hosted role acceptance must be checked against the deployed commit. A green build alone does not constitute operational acceptance. Hosted rehearsal records must stay labeled as test data; disable the fixture and suspend the reusable audit account after testing. Retained histories and permanent user codes must not be deleted or recycled.

Known limits: the maintenance note-only interface rejects an applicable published media requirement; financial integration totals remain unavailable where their credentials are intentionally absent; operational report history is bounded to the latest 1,000 canonical records and explicitly becomes incomplete at that bound.
# Hosted follow-up

Maintenance technicians now receive the Maintenance queue and send bounded ticket commands through `/api/maintenance`. Commands enforce property, action permission, named assignment, expected-ticket conflicts, server-derived submitter/verifier identity, independent inspection, and atomic history. They do not receive general Tools write access. Bar coverage is visible directly on the Bar dashboard using the published roster projection. Seven additional command-boundary tests cover staff submission, stale records, other-person ownership, assignment/verification restrictions, self-verification, property/authentication and failed commits.

The isolated hotel-day walkthrough found and corrected three additional defects: Postgres JSON key ordering caused a false published-policy edit rejection immediately after a saved command; Reception could verify beds but could not read their shared work state; the brief reintroduced final Guest Moment dispositions as delivery commitments. Unchanged policy comparison now ignores object key ordering while preserving array order and content protection. Verifiers receive read access to bed work without Cleaning mutation permissions. The brief excludes final dispositions and withholds execution instructions for plans awaiting authorization. Bespoke published event plans are distinguished from standardized Activities. Save errors remain visible across background refresh until the next explicit action.

Regression coverage includes the actual source-controlled policy pack after a JSONB-style round trip, preserved immutability, completed/no-attention/missed dispositions, and the Reception/Bar permission boundary. Production remains unchanged.
