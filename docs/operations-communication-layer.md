# House OS Operations Communication Layer

This subsystem keeps operational authority, message history, acknowledgement history, and verification state in House OS. Microsoft Teams is a transport only.

## Configuration

The initial `OPS` route requires these server-only values:

- `OPS_MESSAGING_ENABLED=true` — global external-delivery switch. Any other value suppresses delivery while preserving the canonical record.
- `TEAMS_OPS_WEBHOOK_URL` — the HTTPS trigger URL from a Microsoft Teams Workflow / Power Automate flow. Accepted provider hosts are limited to Microsoft Logic Apps, Power Automate, and Power Platform domains.
- `TEAMS_INBOUND_SHARED_SECRET` — a random server-only value shared with the inbound Workflow. It may be supplied as a bearer token, or used to calculate `x-houseos-signature = HMAC-SHA256(secret, "<timestamp>.<raw-body>")`.
- `TEAMS_OPS_DESTINATION_ID` — the stable Teams Ops chat identity expected on inbound events.

Never expose these values to browser code. The status API reports only configured/not-configured state.

## Outbound Workflow

Create a Teams Workflow using the supported webhook trigger, then post the received `message` field into the existing **Ops** group chat. The House OS request body is:

```json
{
  "audience": "OPS",
  "correlationId": "stable House OS reference",
  "message": "bounded phone-readable operational text"
}
```

A successful webhook submission proves `SENT`. It does not prove `DELIVERED` unless a future transport supplies an actual delivery receipt.

## Inbound Workflow

Create a separate Workflow with the Teams trigger **When a new message is added to a chat or channel**, restricted to the Ops chat. POST a normalized JSON body to:

`POST /api/communications/inbound/teams`

Required headers:

- `x-houseos-timestamp`: current Unix milliseconds
- either `Authorization: Bearer <TEAMS_INBOUND_SHARED_SECRET>` or `x-houseos-signature` as described above

Required body fields:

```json
{
  "externalMessageId": "Teams message identity",
  "destinationIdentity": "the configured Ops chat identity",
  "senderIdentity": "Teams sender identity",
  "senderDisplayName": "display name",
  "timestamp": "ISO-8601 event time",
  "messageText": "reply text",
  "replyToExternalMessageId": "optional Teams reply identity",
  "correlationId": "optional House OS correlation reference"
}
```

House OS accepts only bounded, authenticated, fresh events for the configured destination. Replayed external message IDs are idempotent. Unmatched replies are retained as `UNCORRELATED`; they are never guessed into an operational record.

## Acceptance boundary

`POST /api/system/e2e/communications` is available only in the isolated Preview environment and requires `SYSTEM_CONFIG_EDIT`. It exercises the deterministic `BAR_INTERVENTION_20` producer through a fake transport. It does not prove real Teams delivery.
