# House OS Agent Instructions

## Operator Acceptance Standard — mandatory for Work

**A House OS operator-facing feature is not verified merely because the API succeeds, automated tests pass, the build succeeds, or the page renders.**

Work must verify every operator-facing feature through the browser exactly as a normal authorized House OS user would use it.

Required human acceptance sequence:

**SEE → ACT → RECEIVE FEEDBACK → FIND RESULT → REFRESH → FIND RESULT AGAIN → CHECK FROM ANOTHER RELEVANT USER/ROLE**

After completing the workflow, explicitly answer all of the following:

- Can the user tell that the action succeeded?
- Can the user find what they just created or changed?
- Does the result survive refresh or re-login?
- Does another authorized user or department see the same canonical truth when the workflow is meant to be shared?
- Is there any point where a normal operator would reasonably ask: **“Where did it go?”**

A usability or retrieval failure is a verification failure even when the underlying technical tests pass.

**A user action is not complete when the button is clicked. It is complete when the resulting truth can be found again.**

### Verification reporting

For operator-facing changes, Work must report **Technical Acceptance** and **Operator Acceptance** separately. Do not state that a feature is “verified,” “done,” or “ready” unless both pass.

If any required human-acceptance step cannot safely be performed, report it as **NOT TESTED** rather than assuming success.

## Environment Proof Rule

Before diagnosing, testing, or verifying Production, Work must prove the environment rather than infer it.

At minimum, identify and report:

- hostname/domain being exercised
- Vercel environment/target
- deployment identity
- Git commit SHA serving that deployment
- database/project identity

For House OS Production, evidence must show that the request and data belong to the actual live House OS environment. A branch name, familiar data, or a successful login is not sufficient proof by itself.

If Production identity cannot be established, stop and report the environment as **UNPROVEN**. Do not draw Production conclusions from Preview, local, branch, or isolated database evidence.

Never expose credentials or secret values while proving environment identity.

## Evidence Classification Rule

Material conclusions must distinguish the strength of the evidence. Use these labels when relevant:

- **OBSERVED** — directly captured from the system, UI, logs, database, or tool output.
- **RECONSTRUCTED** — deterministically derived from known executed code and confirmed state, but not captured verbatim at the time.
- **INFERRED** — best-supported explanation, but alternatives remain possible.
- **NOT TESTED** — required verification was not performed.

Do not describe reconstructed or inferred evidence as directly observed.

## No Silent Failure Rule

An operator action must never appear successful when a required write, persistence step, source lookup, authorization check, or other required operation failed.

Required failures must be visible to the operator or clearly represented as unavailable/incomplete. Do not swallow an error merely so the page can continue to look healthy.

**Incomplete truth must not masquerade as complete truth.**

## Actionable Data Must Have Canonical Backing

If House OS presents information as actionable, the server must guarantee that the canonical state required to perform that action exists, or establish that state from the authoritative source before accepting the action.

Do not create canonical operational truth solely from untrusted client-supplied fields when an authoritative source exists.

If canonical backing cannot be established from the authoritative source, fail closed with a clear explanation.

**House OS must not show an operator a working action that leads to nowhere.**

## Release Authority Rule

Group small, non-urgent changes into one release pull request. Collect them on a shared batch branch, run focused checks as each change lands there, and open the pull request against the release branch when the batch is ready for its full checks. Put each included change in the pull request description. An urgent operational fix or an explicitly requested separate release can ship on its own. The Front Desk inspection rehearsal applies to each production release, including a batch.

Work may investigate, create isolated branches, implement code, run tests, and prepare isolated Preview deployments when those actions are within the requested task.

Work must not perform any of the following without the user's explicit authorization for that specific action:

- merge a pull request into the live/release branch
- deploy or promote a change to Production
- mutate Production operational or guest data for testing
- run a Production schema migration
- change Production credentials, secrets, environment variables, or service configuration

A request to diagnose, fix, test, or prepare a release is not implicit authorization to merge or change Production.

## Smallest Safe Change Rule

When correcting a defect, first repair the smallest broken boundary that fully resolves the confirmed failure.

Do not bundle unrelated refactors, schema changes, architectural redesigns, dependency changes, or cleanup into a defect fix unless they are demonstrably necessary for correctness or safety.

If a larger change is necessary, explain why the narrow fix is insufficient before expanding scope.

## Production Safety

These standards do not authorize Production data writes. Use isolated Preview environments and synthetic data for write testing unless the user has explicitly authorized the specific Production action.

Do not copy Production credentials, guest data, or secrets into Preview/test environments. Do not weaken fail-closed environment isolation to make a test pass.

Production verification must identify the actual live House OS environment before drawing conclusions from it.
