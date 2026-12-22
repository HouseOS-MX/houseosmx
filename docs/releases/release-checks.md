# House OS release checks

Group non-urgent changes into one pull request against `house-os-3-11-parity`.
Use a routine `batch/`, `fix/`, `ui/`, `feat/`, `test/`, `ops/` or `release/`
branch. Vercel skips automatic Git builds on those branches and on the
release branch. For a requested hosted workspace use a dedicated
`preview/` branch. Reserve `preview/front-desk-inspection-continuity` for the
isolated rehearsal. Never put live data or production credentials there.

1. Run the affected tests locally. Open the PR once the batch is ready.
   Dispatch the normal **Front Desk release rehearsal** on the exact PR head
   alongside **House OS CI**. A new head needs new checks. An obsolete PR
   run can be cancelled. Production jobs stay serialized.
2. Both CI jobs classify the actual merge diff independently. They must
   agree on the tree, path and digest of the actual test list. Every path runs the build, route budgets,
   workload models, release tests, affected browser tests, and the isolated
   House Manager, login-security and historical transport suites. Every
   path requires the two-version inspection. See the run summary for the
   selected path. Branch names and PR labels cannot select it.
3. Before an authorized merge confirm the current serving deployment, its
   inspection baseline tag, the release ref, PR head, tested tree, successful
   CI and successful standard rehearsal. Use a two-parent merge. Confirm
   the merged tree matches and the release push check passes. Hold on any
   other writer or baseline drift.
4. With release approval, deploy the exact merge SHA as the production Git
   ref and SHA. Keep the existing production check enabled. When a recent
   standard rehearsal matches both source versions, its run link appears
   in the production check summary. Missing, stale or mismatched proof
   runs the two-version rehearsal again. Changes to the rehearsal,
   workflows or Vercel configuration always take the full path.
5. Verify the production inspection status, serving alias, SHA, health,
   scheduled jobs, new baseline tag and signed-in page after refresh.
   Retain the prior deployment for rollback. Never manually mark a check
   successful. Re-running the production inspection workflow forces a
   fresh rehearsal.

## Automatic paths

- **Visual** runs focused unit tests, access controls, and screen, session
  and mobile navigation checks for plain JSX labels or simple existing
  color, typography and spacing declarations in a covered screen.
- **Layout** runs affected tests and additional browser journeys for
  literal HTML class or existing layout declaration changes.
- **Affected** covers the existing calculation and display modules listed
  in `scripts/release-impact.mjs`. All three focused paths include changed
  tests, transitive consumers, tests of old and new runtime dependencies,
  screen families, file-based assertions and safety tests. Server consumers
  require both browser groups. Type-only imports count as consumers and
  the application build checks types. A shared type alone does not pull in
  every sibling. Test filters cannot be supplied by PR labels or authors.
- **Full** runs all unit tests and both browser groups. This includes changes
  to permissions, storage, server code, unlisted logic, new source files,
  deleted files, unknown screens, missing history, uncertain imports,
  changes over 12 files and selections covering at least 80% of test files.
  Debug serially with
  `npx playwright test`.

House OS CI runs the full suite on the default branch nightly at 08:17 UTC
(02:17 Mexico City). Use **Run workflow** to request a full run manually.
Neither event reuses PR evidence or deploys anything. Check the Actions
results for overnight failures. Treat a failing baseline as a release issue
and investigate before merging. The inspection rehearsal remains a separate
release check, independent of the nightly run.

The allowlist in `scripts/release-path.mjs` covers specific files for
Front Desk, Overview, Bar, Schedule, Events, Maintenance and Reports.
Add browser coverage before expanding it. Confirm the affected screen
and its main task after refresh in a signed-in browser for each release.
