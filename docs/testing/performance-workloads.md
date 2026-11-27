# Controlled performance regression workloads

These tests run in the existing `npm test` CI step through Vitest's normal
`tests/**/*.test.{ts,tsx}` discovery. No second broad suite, production call,
provider refresh, workflow permission or application timeout is added.
For a short local run: `npx vitest run tests/performance`.

The existing CI test step now creates a fresh runner-temporary JSONL file and
passes it to `npm test` through `HOUSEOS_PERF_RESULTS`. Each workload appends one
complete line per fixed flow/connection. The next step runs
`node scripts/summarize-performance-workloads.mjs "$HOUSEOS_PERF_RESULTS"` even
after a failed test step. It validates exactly six pairs: CLEANING, PHOTO and
MAINTENANCE × constrained and slower profiles, three repeats each, with OPEN,
SAVE and REOPEN phases. Missing/duplicate pairs, extra fields, invalid metrics,
wrong connection parameters or mismatched measurement bases fail the step.

The script prints and appends a fixed-field Markdown table to GitHub's run
summary. Only known labels and validated numbers are rendered; raw input text,
record/staff/source identifiers and paths are never copied. A failure summary
says NOT VALIDATED and exits nonzero; it does not erase the original test failure.
Local usage accepts an optional summary file as the second argument, otherwise
it uses `GITHUB_STEP_SUMMARY` when present. Each input must belong to one fresh
run, never combined heads or previously retained samples.

This modeled set covers only Cleaning, Photos and Maintenance. A/B/C's Brief,
Schedule and Staff Overview gates and Control's real compiled-browser evidence
may use different methods; their results stay separate rather than being forced
into these six pairs. Control's post-build route JavaScript guard is unchanged.

## One protocol for the six flow owners

Use `tests/helpers/performance-workload.ts`. Mount the real component/runtime,
serve a fixed synthetic canonical fixture at its actual relative API paths, and
drive explicit deliveries inside React `act`. A phase ends only when the real
rendered usable state, confirmed feedback, or qualified uncertainty is present.
An immediate optimistic row, mutation receipt alone, generic `hasPhoto`, changed
revision alone, or a resolved void click handler is not a confirmed result.

| Flow | Real entry boundary | Canonical proof / owner of flow-specific integration |
| --- | --- | --- |
| Brief | `/operations/events/[id]`, scoped command PATCH | Same dated occurrence + exact Results/debrief readback; B owns its optimization/fixtures. |
| Schedule | `/tools/schedule`, existing schedule command/readback | Same dated assignment, CAS/receipt and authorized reopen; C owns its optimization/fixtures. |
| Staff Overview | `/operations/staff-overview` saved projection | Rendered authorized coverage/country summary without waiting for optional map geometry; A owns its optimization/fixtures. |
| Cleaning | Actual Housekeeping page; `operations?view=housekeeping` and work POST/GET | Physical-work state and original receipt; missing receipt stays unconfirmed. D fixtures described below. |
| Photos | Actual `StaffPhotoEditor`, metadata GET, FormData POST | Exact new UUID version and advancing revision, followed by matching metadata; D fixtures below. |
| Maintenance | Actual page + `ToolsRuntimeProvider` + `MaintenanceSteps` | Ticket-local operation receipt in returned canonical Tools envelope; D fixtures below. |

This D change directly benchmarks the final three flows. The first three must
be bound to A/B/C's actual final source/fixtures and their newly measured budgets
when Control integrates the batch. Their existence in this table is not a claim
that D measured them. Route JavaScript bytes have a separate Control-owned
post-build gate; do not duplicate it here.

## What is measured and gated

- Each normal workload repeats three times for each connection: 180 ms RTT with
  128 KiB/s body throughput; 350 ms RTT with 64 KiB/s. No real sleeps occur.
- HTTP bodies are actually serialized. JSON and multipart upload bodies are
  counted in bytes. Completed response bodies, request/read/write counts and
  pending requests are recorded per OPEN, SAVE, CHECK and REOPEN phase.
- `HOUSEOS_WORKLOAD` JSON lines report median and slowest **modeled** milliseconds
  plus maximum bytes/counts. With three repeats, the slow case is the maximum,
  not a statistically supported production p90.
- Hard limits apply only to reproducible byte/count/pending metrics and actual
  functional outcomes. There is no CI runner wall-time pass threshold. A held
  optional dependency cannot be delivered by the driver: first-use must still
  reach its usable UI or the bounded-delivery assertion fails.
- The model accounts for per-request RTT plus body transfer. It is not a browser
  network emulator: no shared-link congestion, TLS/HTTP headers, compression,
  CPU, database, rendering, JavaScript chunks or `<img>` downloads are timed.
  Separate data-transfer/server/browser gates and real device measurements are
  still required. Simulated numbers must not be presented as live latency.

## D's fixed representative workloads and budgets

Cleaning uses the existing busy-day source fixture: 80 departures/turnover
positions and 40 arrivals. The real queue builder and Cleaning projection retain
all turnover/reconciliation records and original clocks. The API's saved-source
freshness envelope is supplied. The selected current released turnover is
started once, and its IN_PROGRESS state is found after remount.

- OPEN / REOPEN: one queue GET, no writes, <=100 KiB response body.
  #535 fixture baseline is 95,988 bytes; this is a rounded regression ceiling,
  not a production population limit.
- SAVE: one POST, no extra confirmation GET, <=512 bytes in each direction.
- Lost response: at most metadata + one bounded work-record GET, <=1 KiB total
  returned bodies, zero repeated START/SUBMIT. Without an original receipt,
  canonical status does not manufacture confirmation.
- House/dated-work subscription and audit storage are supplied context adapters;
  their startup or audit database transfer is **not measured** by this page gate.
  Existing `housekeeping-read-payload` tests separately exercise the actual
  bounded API/storage projection, revision/reset and authorization boundaries.

Photos uses an in-memory 128 KiB synthetic PNG-typed File, an existing private
photo, and real editor callbacks. It does not claim server image decoding is
tested by this synthetic byte file.

- OPEN / REOPEN: one metadata GET, <=256 bytes, no writes.
- SAVE: one upload + one exact-version metadata GET; request body <=file size
  +2 KiB multipart allowance; combined responses <=1 KiB.
- Failed confirmation keeps the selected File in memory; CHECK is one GET and
  <=256 bytes, never another upload. Remount reads the saved version and does
  not claim an earlier unobserved save receipt. Image decoding/private-storage
  authorization continue to be covered by the existing protected photo tests.

Maintenance uses 24 synthetic tickets with three existing ordered steps and
real transition-generated history per ticket. The normal Tools runtime refresh
loads the fixture through a test storage adapter; the actual page requests role
labels, which remain held throughout. A real Add step form invokes the unchanged
runtime POST. The server fixture runs `parseMaintenanceStepCommand` and
`transitionMaintenanceStep`; returned history must include the exact operation.

- OPEN / REOPEN: two reads (canonical Tools + held optional labels), zero writes,
  <=128 KiB completed response body and one intentionally pending optional read.
- SAVE: one POST, zero redundant readbacks, <=512-byte command and <=128 KiB
  returned canonical envelope. Double submission cannot add another command.
- Lost reply stays uncertain. Only an explicit same-operation retry is allowed;
  the server transition recovers its existing receipt without a second history
  addition or revision increment. This gate does not replace cookie/auth,
  database transaction, RLS or full shared-state bootstrap tests.

## Negative control and changes to budgets

Set `HOUSEOS_PERF_NEGATIVE_CONTROL=cleaning-full-payload` for the Cleaning workload
only. The same real page receives the old full queue, including ordinary arrival
cards it does not render. Its OPEN response exceeds the 100 KiB ceiling and the
normal test command exits nonzero. No source/workflow mutation or real service is
used; unset the variable afterward. Retain that failed proof alongside the final
positive evidence. Never ship CI with the negative-control variable set.

Budget increases require an explained fixture/source change and before/after
measurements; do not simply raise limits until CI passes. Keep fixed population,
history scale, original clocks, null/unknown semantics, user/property boundaries,
receipt checks and all save-denial assertions. Never tune by deleting evidence
or dropping canonical confirmation. Real Staff/device acceptance stays separate.
