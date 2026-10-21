# WhatsApp management alerts candidate

## Release boundary

This candidate is isolated on `feature/whatsapp-management-alerts`. It has not been merged, deployed, connected to Meta, or supplied with Production credentials. No Production schema or data change is required: delivery state is persisted through the existing `houseos_shared_documents` compare-and-swap boundary and every queue, dispatch and delivery-status transition is appended to the existing system audit ledger.

## Delivery decision

House OS defaults to `INDIVIDUAL_FANOUT`. The existing management WhatsApp group is untouched. Meta's Groups API is conditional on account eligibility and does not make an existing ordinary WhatsApp group an API destination. Group capability must be checked in the authenticated Meta account before any group design is approved.

## Server-only configuration

Never prefix these values with `NEXT_PUBLIC_`.

- `WHATSAPP_GRAPH_API_VERSION`: explicitly pinned supported Graph API version.
- `WHATSAPP_PHONE_NUMBER_ID`: dedicated House OS / Apapacho sender ID.
- `WHATSAPP_WABA_ID`: non-secret WhatsApp Business Account ID retained for account proof.
- `WHATSAPP_ACCESS_TOKEN`: secret system-user token with only required WhatsApp permissions.
- `WHATSAPP_APP_SECRET`: secret used to verify `X-Hub-Signature-256`.
- `WHATSAPP_WEBHOOK_VERIFY_TOKEN`: random secret used only for webhook subscription verification.
- `WHATSAPP_MANAGEMENT_RECIPIENTS_JSON`: secret JSON array of `{id,name,phone}`; phone must be E.164.
- `WHATSAPP_TEMPLATE_NAME`: approved proactive-alert template name.
- `WHATSAPP_TEMPLATE_LANGUAGE`: approved template locale, default `es_MX`.
- `WHATSAPP_ALLOW_SESSION_TEXT`: default false. Enable only when every send is guaranteed to be inside an active service window.
- `CRON_SECRET`: Vercel-managed cron authentication secret.

## Approved template body

Create a Utility template whose body is:

```text
HOUSE OS — {{1}}

FACT
{{2}}

IMPACT
{{3}}

OWNER
{{4}}

ACTION
{{5}}

DEADLINE
{{6}}
```

Suggested name: `house_os_management_alert`; language: Mexican Spanish. Recipients must consent to receive operational management alerts.

## Webhook

Callback URL after an isolated hosted environment exists:

`https://<approved-host>/api/integrations/whatsapp/webhook`

Subscribe to WhatsApp message status events. GET challenge verification uses the verify token. Every POST must pass Meta's `X-Hub-Signature-256` HMAC check before its payload is parsed or persisted.

## Rule readiness

- Occupancy below threshold: connected to canonical Cloudbeds management view; default 75%.
- Excessive bar discounts: connected to canonical Parrot today snapshot; default 15% of gross sales. "Unexplained discounts" remains omitted because House OS does not yet hold authoritative classification evidence.
- Money discrepancy: connected to the governed Front Desk closing variance; any non-zero combined absolute variance triggers by default.
- Unresolved guest recovery: connected to current House guest cases; triggers only when a follow-up deadline is actually overdue.
- Payment deadlines: connected to current House payment records; default warning window seven days.
- Inventory variance: evaluator is ready but collector is deliberately `UNAVAILABLE`; House OS does not yet have canonical stock-movement reconciliation from the Sep 2 verified baseline.
- Permit deadlines: evaluator is ready but collector is deliberately `UNAVAILABLE`; permits do not yet have a canonical House OS record.

Unsupported source truth fails closed and is returned in `unavailableRules`; it never fabricates an alert.

## Acceptance plan

1. Unit: rule thresholds, exact message format, unavailable-source fail-closed behavior, webhook signature verification, recipient validation, and delivery-status normalization.
2. Isolated Preview: use a test Supabase project and Meta test number only; never copy Production credentials or guest data.
3. Technical Acceptance: authenticated cron, deduplication/cooldown, one accepted Meta message ID per recipient, signed webhook transition through sent/delivered/read/failed, retry-safe persistence, and complete audit entries.
4. Operator Acceptance: SEE alert settings/status → trigger synthetic fact → RECEIVE on each management phone → FIND alert in House OS audit → refresh/re-login → FIND it again → verify visibility from another authorized management role.
5. A merge, Production migration, Production environment-variable change, or Production deployment requires Mario's explicit approval.
