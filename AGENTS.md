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

### Verification reporting

For operator-facing changes, Work must report **Technical Acceptance** and **Operator Acceptance** separately. Do not state that a feature is “verified,” “done,” or “ready” unless both pass.

If any required human-acceptance step cannot safely be performed, report it as **NOT TESTED** rather than assuming success.

### Production safety

This standard does not authorize production data writes. Use isolated Preview environments and synthetic data for write testing unless the user has explicitly authorized the specific production action. Production verification must identify the actual live House OS environment before drawing conclusions from it.
