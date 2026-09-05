# House OS v1 completion checklist

This checklist is the working backbone for v1. The operating rule is strict: **real connected data or Not available yet. No fake production information.**

## Foundation
- [x] Cloudbeds PMS live operational source
- [x] Cloudbeds Accounting connected
- [x] Cloudbeds reporting parity for occupancy, ADR and RevPAR
- [x] Canonical Cloudbeds revenue reporting path
- [x] System-wide source registry / truth rule
- [x] Master-access + role-permission architecture scaffold
- [x] Bind permissions to authenticated individual users after hierarchy is approved
- [x] Enforce permissions at navigation, route and API levels
- [ ] Audit every production-facing module for seed/simulation/placeholder values
- [ ] Standardize empty state: `Not available yet` + expected source

## Owner / finance
- [ ] Financial Health: yesterday / today / tomorrow structure
- [ ] Financial Health: historical date / period search
- [ ] Financial Health: Excel export
- [ ] Financial Health: monthly expense total + expense categories
- [ ] Financial Health: simplified P&L using only connected sources
- [x] Today’s Financial Pulse remains day-specific
- [ ] Outstanding balances
- [ ] Deposits / advance-payment liability
- [ ] Real booking-channel mix from Cloudbeds sources only
- [ ] No hard-coded OTA/channel names; show only channels actually returned for the property
- [ ] Cross-property owner reporting

## Guest intelligence
- [ ] Birthday in the House alert from authoritative guest DOB/profile data
- [ ] Birthday alert in Daily Briefing / owner-relevant attention layer
- [ ] Suggested birthday action without auto-creating unsupported facts
- [ ] Returning guest recognition
- [ ] Anniversary / meaningful-stay moments if authoritative data exists
- [ ] Parrot integration for guest communications intelligence

## Integrations
- [ ] Parrot production connection and field mapping
- [ ] Diamo production access; until then show Not available yet
- [ ] Integration health / freshness registry exposed in UI where useful
- [ ] Source lineage for every management metric

## Module completion sequence
Backbone first. Then use the system in real operations. Then perform a deliberate module-by-module polish pass driven by observed friction.

- [ ] House overview
- [ ] Living house
- [ ] Housekeeping
- [ ] Shift execution
- [ ] Handover
- [ ] Command center
- [ ] Guest care
- [ ] Guest intelligence
- [ ] Event command
- [ ] Bar dashboard
- [ ] Financial health
- [ ] Today’s financial pulse
- [ ] Money control
- [ ] Standards + audits
- [ ] Audit trail
- [ ] Tools

## Page discipline
Every production page should make its primary question obvious. Examples:
- What is happening today?
- What needs attention now?
- How is the business performing?
- What decision or action is required next?

Polish is intentionally last. Information architecture, source truth, permissions, persistence and operating loops come first.
