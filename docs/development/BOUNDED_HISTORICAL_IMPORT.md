# Bounded historical import preparation — draft / HOLD

This supersedes the blanket Preview-only import restriction in the original #86 design only after a separately authorized release and temporary permit. This candidate does not set a Production permit or import data.

## Mechanism
The existing authenticated POST /api/money/history remains the only write entry point. It requires MONEY_CONTROL and Apapacho property access. The reviewed file is now pinned by SHA-256, property, 2025/MXN, normalization version, 35 dates, 285 expense lines and 33 conflict warnings. Conflicting numeric values must remain null. Original bytes and metadata remain immutable.

Production requires HOUSEOS_HISTORICAL_IMPORT_PERMIT JSON, absent by default, with exactly actorId, approvalId, propertyId, sourceHash, notBefore and expiresAt. The window must be at most one hour and currently active. Database identity must be ovpcjlrafcvqiholopfd and Preview isolation cannot be set. The actor must also independently retain financial/property authority. No client body may confer authority. The permit is checked before processing and again after canonical reads.

Preview accepts the same pinned source only under all existing ibpervapzxpkpxhuownv isolation guards. Production permit validation is exercised locally without Production requests.

Only an empty historical scope may accept the first import. Existing exact source retry is a no-op retaining original import time/actor/audit. A different source or nonempty unrelated scope fails closed. The single shared-document CAS atomically persists the source, 35 date projections, 285 separate expense lines, conflict/null evidence and import authorization metadata. There are no independent row writes to partially complete.

## Source
SHA-256: 41e847e013d87c81c0d88902bc38a70eaaec46b1e84df78d62577c0d9d7fffad
Property: 8335835769864192
Identity: hash:2025:MXN:apapacho-csv-v1
Reception basis: collections, never earned stay revenue.
Private CSV is not committed. The digest and expected counts are the reviewed manifest, not financial data.

## Proposed one-time Production procedure — NOT EXECUTED
1. Approve exact tested code candidate for release separately; deploy with permit absent and prove Production identity/import disabled.
2. Obtain explicit one-time import/configuration approval naming this hash, metadata, canonical actor ID and approval reference. Confirm historical scope empty and record Payment/Cash fingerprints; current PMS/POS remain untouched.
3. Set the single temporary permit with a current UTC window <= one hour, actor, property and hash. Rebuild with existing Production settings and this temporary permit only. Account for build time; if expired, fail closed and obtain a valid approved window without bypasses.
4. Authorized actor signs in, opens Money → Payments → Historical financial reference, selects exact reviewed CSV, confirms 2025/MXN/collections and imports once. Capture canonical success, source identity and audit actor/time/approval.
5. Retry same file: no new source/revision or audit rewrite. Verify raw download hash, 35 dates, 285 separate expense lines, 33 conflicts/nulls, read-only second role, refreshed reference, unchanged Payment/Cash fingerprints and no PMS/POS writes.
6. Remove permit and rebuild Production; verify import disabled. Expiry independently closes old deployment requests even if cleanup/rebuild is delayed. Do not retain permanent enablement.

## Rollback
Removing/expiring permit prevents new import writes. Code rollback does not delete historical provenance. If a data problem is found, stop exposing/using the reference pending separately approved recovery; never rewrite unknown values, delete raw evidence, or restore the whole shared database over current financial records. Existing source hash prevents a different file being substituted. No schema migration required.

## Limitations
A temporary Production config change/rebuild and explicit import approval remain necessary. No such change is included now. No current variance, complete expenses, profit or room revenue comparison is introduced. The one-hour window is a technical safety cap, not accounting policy. Normal financial read/download permissions remain unchanged. No Michael Front Desk work is included.
