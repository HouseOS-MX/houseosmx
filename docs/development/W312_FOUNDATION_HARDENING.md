# W3.12 — Foundation Hardening / Production Truth Audit

## Purpose

W3.12 hardens the House OS v1 backbone after the operational exception loops are in place. It does not add a new hotel workflow. It makes the existing system harder to bypass, harder to misread, and less able to present invented production truth.

## Backbone rule

**Authenticated person → resolved individual access → permitted page/API → authoritative source or persisted identified user input → governed work → retained audit history.**

A hidden navigation item is not a security boundary. A typed URL is not an authority grant. A client-side state object is not permission truth. Missing external data is not permission to invent a replacement value.

## Access boundary

House OS already supports role defaults plus persistent individual user access assignments. W3.12 makes the production-page resolver canonical across desktop navigation, mobile navigation and direct-route rendering.

Late-added modules must carry explicit permissions rather than falling through to a broad parent route. This includes Capacity Control, Deeper House, Cloudbeds operations, Bar Inventory, Requirement detail, Three S and People/access surfaces.

Nested routes are resolved by the most-specific matching path across the full permission registry. A broad module permission therefore cannot mask a stricter child route such as the Owner Financial Pulse.

Core W3.5–W3.11 mutation/read APIs remain server-authoritative and must resolve the authenticated user's effective profile before executing governed work.

## Historical shared-state compatibility

House OS can encounter an older or partially projected `house` shared document created before every current RuntimeState collection existed. W3.12 normalizes missing collection fields at the storage read boundary so newer engines do not crash when an old document lacks arrays such as `guestCases`, `tasks`, `handovers` or `standardAudits`.

This is deliberately **read-time schema compatibility**, not invented production truth:

- missing collections become empty collections;
- existing values are preserved;
- the persistent document is not rewritten simply because it was read;
- House OS does not manufacture an operating date, room condition, simulation state, metric or external fact.

## Test-only boundary

Browser fixture endpoints are allowed only when `HOUSEOS_E2E=1` and the authenticated user has `SYSTEM_CONFIG_EDIT`. A normal hosted House OS deployment must return 404 for those endpoints.

## Production truth boundary

The system-wide source rule remains:

1. Connected and authoritative: show the real value with its source/freshness context.
2. Missing or unvalidated: show `Not available yet` and identify the source required where useful.
3. Never fabricate, estimate, seed, demo or infer a production value merely to fill UI space.

W3.12 adds regression checks across operating, Front Desk, Owner and Tools UI source against obvious mock/demo production-value identifiers and keeps the canonical unavailable-state wording centralized in the source registry.

## Closure contract

W3.12 is closed only when all of the following are true on one canonical commit:

1. Core production routes resolve to explicit permissions.
2. Nested routes preserve the most-specific permission.
3. Desktop navigation uses the same permission resolver as direct-route rendering.
4. Mobile navigation uses the same permission resolver as direct-route rendering.
5. W3.5–W3.11 governed APIs are authenticated and resolve effective user permissions server-side.
6. Shared-state mutation remains permission-projected and cannot erase unauthorized fields.
7. Historical/partial House documents cannot crash current Requirement projection merely because a newer collection field is absent.
8. Test-only source fixtures are environment-gated and permission-gated.
9. Production UI truth audit finds no obvious mock/demo production-value identifiers.
10. Canonical `Not available yet` wording remains centralized.
11. Unit/acceptance tests pass.
12. Production build passes.
13. Chromium browser E2E passes.
14. The same exact SHA is successfully deployed on Vercel.

## Non-goals

W3.12 does not redesign individual modules and does not invent missing source data. Module-specific UX polish remains the later v1 completion pass.
