# Integrated visible timing

Optional diagnostics measure feedback from the existing business workflows. They
do not send work, add source reads, retry commands, or decide whether work saved.
The recorder remains off until the operator explicitly starts it.

| Flow | Start | Confirmation authority | Uncertainty and reopen |
| --- | --- | --- | --- |
| Dated brief Results/debrief | Accepted save tap, including local validation time; no sample for a no-op | Existing exact canonical plan/receipt and scope match, followed by its visible confirmation | One SAVE token through checking or deliberate original retry. A restored original intent can start a separate REOPEN on explicit read-only Check. A write retry cannot certify the earlier save's durability. |
| Builder plan/Standard | Accepted deliberate save tap | Existing unique canonical response or saved-only original-intent match with required revision | Same SAVE through original-command checking/retry. Restored original proof permits an explicit read-only REOPEN. Fencing an old command never counts as Saved; a retry cannot create prior-durability proof. |
| Shift | Existing Schedule request after source/security preflight | Existing touched-intent matcher/current authority/revision, with Schedule feedback actually rendered on the Schedule route | Same original token through `CHECKING.recovered` and `Saved after checking`. Expected business state stays only in the normal authorized runtime. No automatic REOPEN without retained proof; the missing original audit receipt stays disclosed. |
| Cleaning | Independent accepted Start/Submit tap | Existing committed canonical response, or exact original cleaning receipt matched by the saved-only check | Separate tokens per action. Unknown response without receipt stays unconfirmed. A confirmed cleaning state does not confirm incomplete Requirement or physical readiness. |
| Photo | Accepted upload/change tap | Existing original revision/version receipt matched by canonical metadata | Original token survives GET-only checking. A newer photo, global revision, or ordinary reopen without original receipt cannot confirm this upload. |

Feedback is queued after React commits the matching notice, then uses the
foundation's two animation frames. This approximates rendered feedback, not
physical display timing. Superseded feedback is not counted as visible. Schedule
uncertainty remains represented when intermediate checking is batched into its
final `Saved after checking` notice. Context resets invalidate earlier tokens.

OPEN uses populated authorized content, not a loading/error placeholder.
StaffOverview's existing SHIFT OPEN hook is not duplicated. Photo OPEN is mounted
only inside the actual avatar dialog and waits for its canonical editor metadata;
closed embedded People editors do not manufacture open samples. Dated/Builder
and Cleaning screen hooks use their actual populated state. Generic page load,
HTTP success and `hasPhoto` are never automatic REOPEN proof. The panel's explicit
untimed operator-observed reopen remains a separate evidence class.

## Local verification basis

The isolated browser harness uses the actual Shell, panel, dated brief, Builder,
Schedule/ToolsRuntime, Cleaning, and Photo components with synthetic authorized
context and an in-memory transport. It does not exercise live Next authentication
or installed Production storage. It blocks all external requests. Fixed synthetic
operating time keeps date guards intact. Local checks use 1440px and 390px browser
viewports; these are not physical-phone or house-WiFi measurements.

The scenario retains unknown results, reopens/checks original brief and Builder
intent, checks a shift without replay, preserves Cleaning's incomplete Requirement
warning, and checks the exact photo version. Each workflow makes one deliberate
write. Timings contain only the foundation's fixed fields; exported summaries do
not contain business IDs, original requests, names, or draft values. Stop clears
the diagnostic session. Earlier fixture failures and environment limitations are
retained separately; final evidence must identify its exact source basis.

Control owns final integrated CI, the compact Event Command GET, reserved dated
brief end-to-end test, and the single release. No Production or operational test
write was performed by this timing integration.
