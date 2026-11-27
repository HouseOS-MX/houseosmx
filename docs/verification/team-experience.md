# Local team-experience timing

This optional client-only measurement is prepared for the integrated performance batch. It does not save work, change access, fetch records or send telemetry. Real staff-phone / house-Wi-Fi timings are UNMEASURED; no physical device was available.

## Operator use after the integrated release

1. Open https://houseosmx.vercel.app/operations/staff-overview?measureTeam=1 while normally signed in. Both standard and Staff Overview shells use one shared panel. The link is not a claim that this local candidate is already live.
2. Expand **Local timing**. Choose device/network evidence voluntarily; leave unverified if unknown. Synthetic mobile and operator-declared phone/Wi-Fi remain separate.
3. Press **Start local measurement**. For a meaningful screen-open sample, navigate away and tap Staff overview normally. Starting on an already loaded screen produces a separately labelled partial MOUNT sample, not full load time.
4. Perform ordinary permitted Cleaning, photo or Event brief actions only when you intend to do that work. The integrated save controls must call the hooks below. The timing panel never starts an operational submission or retries it.
5. Read each flow's n, confirmed/failed/unconfirmed/unavailable/pending counts, median and nearest-rank p90. Small samples are exploratory. Hidden-tab durations are excluded. After-checking confirmation retains the original tap and the time of first uncertainty.
6. Reopen an expected saved result. A caller may record canonical REOPEN only when its existing authorized read matches that expected result. A page rendering, an old photo existing, or HTTP200 alone is insufficient. Without a safely retained expectation across full reload, there is NO automatic durability sample. Alternatively, press **I reopened and found my saved result** only after personally checking: this adds an explicitly OPERATOR_OBSERVED, untimed sample, not canonical proof.
7. **Copy numeric summary** copies only fixed groups, counts and durations. **Stop and clear** removes this tool's local samples and measures. Nothing is uploaded. The session ends after30minutes or verified account/property/rights change.

## Wiring contract (B / integrated owner)

```ts
import {beginTeamExperience, finishTeamExperienceVisible} from '@/lib/team-experience';
import {useTeamExperienceScreen} from '@/lib/use-team-experience-screen';

const token = beginTeamExperience('BRIEF', 'SAVE', {basis:'TAP'});
// Store token in a ref: create it only at the actual user tap, never during rendering.
// After matching visible feedback has committed:
finishTeamExperienceVisible(token, 'UNCONFIRMED');
// If the EXISTING canonical readback later confirms the SAME attempt:
finishTeamExperienceVisible(token, 'CONFIRMED');
```

Flows: SHIFT, CLEANING, PHOTO, BRIEF. Metrics: OPEN, SAVE, REOPEN. Outcomes: CONFIRMED, UNCONFIRMED, FAILED, UNAVAILABLE. Disabled begin returns null. Call visible completion after its UI state commits and never await diagnostics. Two animation frames allow committed feedback to paint; this approximates visible feedback, not physical display latency. FAILED means proven not committed; an ambiguous timeout remains UNCONFIRMED. Do not replace the token during checking. Do not invent canonical proof to make a measurement finish.

`useTeamExperienceScreen(flow, usable, unavailable)` must receive actual authorized populated content readiness, not loading/error text. Staff Overview uses its confirmed operating date and populated, nonpending coverage; an explicitly saved empty shift set is populated. This is coverage-ready, not every lower-page map/source having finished. Normal consented anchor navigation uses its original tap. A consent-restored full navigation can use the browser's original NavigationTiming start; otherwise the basis is MOUNT.

No private record, person, URL, network identifier or form value may be passed to this API. Tokens are opaque tab-local numbers, not source identities. No auth token/cookie is read. Session storage contains at most100 fixed-field samples, voluntary context enums, expiry and a random-salted digest guard of the verified account/property/rights context; raw context values are not stored or exported. Restored pending attempts become UNCONFIRMED, never fresh confirmation or resumed cross-reload timing. Storage/crypto/Performance API failure cannot block work; memory-only mode is labelled.

## Executable checks and evidence limits

Run `node node_modules/vitest/vitest.mjs run tests/team-experience.test.ts tests/team-experience-ui.test.tsx` for original-tap/uncertain/later-confirmation, failed/unavailable partitions, exact quantiles, hidden/invalid clocks, bounded marks, context/expiry/blocked-storage, strict field privacy, operator-observed reopen, populated-screen and two-frame synthetic UI proof. Test fixtures contain no Production data. Controlled clocks are correctness inputs, not measured staff latency.

The integrated owner performs actual isolated390px browser interaction with the final save controls, reports its emulated context and durations separately, and checks touch/readout wrapping. The local React tests alone do not establish responsive layout, real device, house-Wi-Fi or genuine staff acceptance. Existing server phase/receipt logs measure different boundaries and must not be labelled end-to-end phone timing.
