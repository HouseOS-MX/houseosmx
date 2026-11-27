# Schedule save confirmation

Local follow-on to the team-experience batch. No server permission, revision/CAS, publication, attribution, source or operational-record contract changes. The runtime sends the existing deliberate Schedule PATCH once, then checks the existing authorized saved Tools source. A transport timeout never triggers a second write.

## Visible states for integrated timing wiring

`useToolsRuntime().scheduleSave` exposes `{phase,message,recovered?}`. Phases:

- IDLE: initial source says **Synced**, or **Read only · Synced** when there are no Schedule edit/assign/configuration/publication controls. No initial Saved claim.
- SAVING: **Saving…**. The original editor remains; repeated action is blocked.
- CHECKING: **Checking saved schedule…**. GET only. `recovered:true` indicates checking after an uncertain reply, or an explicit later check; keep the original tap token and uncertainty context.
- CONFIRMED: **Last change saved · confirmed** only after a matching authorized canonical read. `recovered:true` displays **Saved after checking**. This refers to the last action, not an unedited newly selected week.
- UNCONFIRMED: keep editor/fields, block another Schedule write, expose **Check saved schedule**. That button calls `runtime.checkScheduleSave():Promise<void>` and does not PATCH. Failed checks remain unconfirmed.
- REJECTED: **Not saved** only for a definite HTTP400/401/403/404/409/413/422 rejection. Editor input remains; no automatic retry.

A should create the SHIFT/SAVE timing token at the actual initiating action and retain it while checking. Use actual visible state after commit; do not infer success from HTTP200, a synced global header, or a generic list reload. No private input/expected-state bridge was added to diagnostics.

## Canonical proof

The helper retains the original intended changed records only in the currently authorized mounted runtime. Every touched Schedule key/ID/business value must match; missing projected collections are not proof of removal. Only server-owned human attribution is excluded from the business comparison. Concurrent unrelated records are allowed, duplicate IDs fail proof. Revision must not precede the receipt, original lost-response intent or a newer currently displayed revision. Current client authorization context is checked before send and again before accepting source. Lost original audit receipt is explicitly qualified even when matching business state is found.

NEW/CLEAR use the same existing pure domain transformation for comparison. Repeating staffing matches each new server-generated assignment uniquely by the complete intended record apart from its server-generated ID/attribution; missing or duplicate matching seats fail confirmation. Existing record IDs stay exact. ACTIVITY_TIME additionally requires the existing original confirmed server receipt: a generic saved read cannot prove the independent audit contract after a lost response. No Activity times, People, Calendar or records are changed by recovery.

After full reload the original expected intent is not persisted, so there is no automatic recovery/durability confirmation. The saved shift remains ordinarily findable; automatic REOPEN timing still needs an existing safely retained expected-state match. Otherwise only the explicit untimed operator-observed measurement is appropriate.

Confirmed later checks close the original responsibility setup or Activities new-shift form using canonical state, without replaying Save. Existing Person selection remains explicitly unconfirmed while its canonical value differs; it never rewrites the displayed saved row optimistically.

## Verification

`tests/schedule-save-feedback-ui.test.tsx` mounts the actual Schedule page and ToolsRuntime with isolated in-memory source transport: deliberate save, lost reply and retained19:45draft, later GET-only recovery, source/publish and Calendar preservation, permission denial, read-only header, reopen findability, retained Person choice, one-day form recovery. `tests/schedule-save-recovery.test.ts` covers record/revision/account scope, omitted/duplicate/conflicting evidence, NEW/CLEAR/repeating staffing and Activity audit boundaries. Existing Activity-hours/time, Cleaning screen and Person-select checks remain relevant.

These are synthetic local tests, not Production submissions, physical phone/Wi-Fi timings or genuine staff acceptance. The final integrated owner performs the mobile browser and combined build/release validation.
