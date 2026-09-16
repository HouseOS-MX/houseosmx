# Guest Conduct acceptance: local role / shared write race

## Evidence

- Exact-head GitHub run 35056812015: units/build passed; browser 12/13. The canonical-loop verifier button was initially disabled, then detached while Playwright waited. CI did not upload the generated trace, so its exact client exception is unavailable.
- Local exact-head canonical-loop scenario passed in isolation.
- Local complete suite reproduced 12/13 with another detached control, this time on Guest Care. The retained trace directly recorded a client exception: `A shared-state update is already saving. Try again in a moment.` The stack ran through `setRole` and the authenticated role bridge; the final page showed the application-error screen.
- The role setter and shared-state locking implementation were unchanged between the Production-equivalent base `1c80000f9a3f7d7d11cd89f20be7a93c6b15f7e5` and candidate `6df01bed865f5e93dcf3b635db3fb0f366cf58b6`.
- Two deterministic tests against the original candidate fail with that exact exception when a role update occurs during a pending write. Both pass with the correction, including canonical rollback after a rejected write.

The local product race is OBSERVED. It is the supported explanation for CI's detached control, but the original CI client exception is not directly captured. A green exact corrected-head CI run remains required.

## Smallest correction

Keep the local acting-role presentation in React state in HouseRuntimeProvider, initialized from the authenticated session. It was already excluded from the canonical write payload. Operational actions still pass through the existing locked shared-state commit; their audit context uses the current role. The role setter now has stable identity rather than changing on every shared-state render.

No server permissions, CAS, revision protection, canonical data ownership, polling intervals, Guest Conduct policy, schema, or credentials change. This is not permission elevation: server authorization continues to use the authenticated profile.

## Regression checks

`house-runtime-role-concurrency.test.ts`: pending write + role update, with success and rejection; exactly one write, no role in its payload, revision preserved, canonical success/rollback preserved, local role retained, stable setter.

The original shared-state lifecycle tests continue to cover overlapping operational mutations, provider failure, rollback, stale revisions and no automatic replay.
