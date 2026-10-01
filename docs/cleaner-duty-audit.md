Cleaner Duty is a read-only diagnostic for Requirement current demand, retained
history, scheduled future work, missing lifecycle policies and unresolved source
identity. It does not repair or close records.

1. Prove the serving Production deployment, code SHA and database project.
2. Run `scripts/cleaner-duty-export.sql` as a read-only SELECT against the approved
   House OS project. Save the returned `audit` object as JSON outside the app.
   The export omits guest names and retains operational IDs and lifecycle facts.
   Never import this export into an application or test database.
3. Bundle the audit with the project's already installed esbuild:
   `node -e 'require("esbuild").buildSync({entryPoints:["scripts/audit-current-requirements.ts"],bundle:true,platform:"node",format:"cjs",outfile:"cleaner-duty-audit.cjs"})'`
4. Run `node cleaner-duty-audit.cjs export.json report.json`.
5. Inspect totals, source/type/state/date counts, oldest current work by source,
   every current/history reason, missing policies and suspicious older current
   work. Suspiciousness is diagnostic; it never expires a Requirement.

The report requires a complete authorized population export and freezes its clock
at capture time. Source freshness uses the existing PMS cache's 30-second live
window. A stale, unavailable, partial or wrong-property source preserves work and
fails source establishment. A scheduled future service is neither historical nor
current work; the record remains queryable.

`shadowReview` checks unknown fail-safe behavior, unfinished physical work,
explicit owner controls, blocked/safety rooms, guest follow-up, financial and
inventory consequences, and input immutability. `releaseReview` additionally
withholds eligibility when exact physical identity / standing-block truth or
current lifecycle policy remains unresolved. A Cloudbeds bed ID is mapped using
the established exact unit mapping, rather than indexed into the House room map.
A matching unresolved canonical blocked-unit case is CURRENT: missing READY
evidence is the outstanding obligation, not permission to declare completion.
Room-move history is never inferred from age, later occupancy, a PMS clean label,
or a source-absence terminalized turnover. The report retains exact per-case
identity evidence and missing-evidence reasons. Tests, protected regressions, build and operator
acceptance are separate gates; the diagnostic alone never authorizes release.

Normal current consumers share `getCurrentRequirementPopulation`. They load
non-terminal rows and at most 100 missing linked objects in batches of eight.
Missing/failed linked reads preserve work. Deeper House's learning sample stays
bounded to 200 retained records; direct Requirement detail and event history
remain available. No new status writes, cleanup migration, permissions or grants
are introduced by this projection.

Release review also checks complete current source obligations against current
canonical Requirements, including stayovers. Missing backing blocks the shadow
and release gates even if every stored-row classification is otherwise safe.
An automatically terminalized source record is not independent READY proof.
The diagnostic reports the exact missing source references and never reopens,
creates, closes or verifies a Production Requirement to make coverage pass.

Adding a source/type requires an explicit policy in
`src/domain/requirement-lifecycle-policy.ts`. An unmatched source/type stays
CURRENT with `UNKNOWN / NEEDS POLICY`; history requires actual canonical terminal
truth or a recognized source-specific lifecycle rule.
