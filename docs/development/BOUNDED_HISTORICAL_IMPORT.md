# Bounded historical import — implemented, permit currently absent

The bounded permit path superseded the blanket Preview-only import restriction in the original #86 design. One separately authorized Production import completed successfully; the temporary permit was then removed. Production import is currently disabled.

## Mechanism
The existing authenticated POST /api/money/history remains the only write entry point. It requires MONEY_CONTROL and Apapacho property access. The reviewed file is now pinned by SHA-256, property, 2025/MXN, normalization version, 35 dates, 285 expense lines and 33 conflict warnings. Conflicting numeric values must remain null. Original bytes and metadata remain immutable.

Production requires HOUSEOS_HISTORICAL_IMPORT_PERMIT JSON, absent by default, with exactly actorId, approvalId, propertyId, sourceHash, notBefore and expiresAt. The window must be at most one hour and currently active. Database identity must be ovpcjlrafcvqiholopfd and Preview isolation cannot be set. The actor must also independently retain financial/property authority. No client body may confer authority. The permit is checked before processing and again after canonical reads.

Preview accepts the same pinned source only under all existing `ibpervapzxpkpxhuownv` isolation guards. Production storage identity uses the canonical resolved Supabase URL.

The completed first import populated one historical shared document at revision 1. Existing exact-source retry is a no-op retaining original import time, actor and audit; it does not advance the revision or create another source. A different source fails closed under the reviewed single-source boundary. The single shared-document CAS atomically persisted the source, 35 date projections, 285 separate expense lines, conflict/null evidence and import authorization metadata. There are no independent row writes to partially complete.

## Source
SHA-256: 41e847e013d87c81c0d88902bc38a70eaaec46b1e84df78d62577c0d9d7fffad
Property: 8335835769864192
Identity: hash:2025:MXN:apapacho-csv-v1
Reception basis: collections, never earned stay revenue.
Private CSV is not committed. The digest and expected counts are the reviewed manifest, not financial data.

## Completed one-time Production procedure

The reviewed source was imported once under an exact actor/property/hash/window permit. Acceptance proved the source hash and raw-byte recovery, 35 dates, 285 separate expense lines, 33 conflicts retained as null, exact-source idempotence and unchanged current Payment/Cash/PMS/POS authority. The permit was removed and Production import was proved disabled again.

Any future import is a new operation. It requires a new explicit approval and bounded permit; the completed approval cannot be reused or broadened.

## Rollback
Removing/expiring permit prevents new import writes. Code rollback does not delete historical provenance. If a data problem is found, stop exposing/using the reference pending separately approved recovery; never rewrite unknown values, delete raw evidence, or restore the whole shared database over current financial records. Existing source hash prevents a different file being substituted. No schema migration required.

## Limitations

No current variance, complete expenses, profit or room-revenue comparison is established. The one-hour window is a technical safety cap, not accounting policy. Normal financial read/download permissions remain unchanged. Growth beyond the reviewed single-source boundary requires a separate design and approval.
