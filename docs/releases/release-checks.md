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
2. CI runs all unit workloads, one application build, route budgets, both
   browser groups and the three isolated suites. Each browser group has its
   own server and temporary database. To debug serially use the original
   `npx playwright test`. Both groups must pass for release.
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
