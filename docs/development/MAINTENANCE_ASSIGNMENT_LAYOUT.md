# Maintenance assignment control visibility

Field Input Ex05 reports no way to save a maintenance edit, possibly while diagnosing. A directly reproduced layout defect can hide the assignment action on narrow screens: the inline grid reserves 180 + 220 + 160px plus a button and gaps, despite the mobile rule changing only flex-direction. At 390px the original synthetic geometry reproduction extended the document to 683px.

The narrow correction replaces the fixed minimum-width inline grid with an auto-fit grid whose minimum is capped by its available container width. Inputs/selects can shrink and the action wraps with the fields. The assignment workflow, permissions, data and persistence code are unchanged. This is not yet proof of the exact operator-reported root cause, nor a general ticket editing feature.

Local validation: 998 tests pass, Production build passes, 14 browser tests pass including eight viewport/container combinations for the assignment controls. No hosted Operator Acceptance has been performed for this candidate yet. Production unchanged.

Separate investigation remains: the existing assignment API wrapper returns local validation success before its commit promise resolves. Do not infer persisted success from that return value. Direct failure/feedback lifecycle coverage is required before declaring the entire Ex05 complaint resolved. Do not broaden the layout fix into unrelated Tools changes.
