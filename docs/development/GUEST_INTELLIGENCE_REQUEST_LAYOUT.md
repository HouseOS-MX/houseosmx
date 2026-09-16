# Field input Ex07 — guest request timestamp overlap

The workbook's embedded K10 screenshot directly shows full ISO timestamps wrapping through the narrow left column and overlapping guest request text. The matching route renders `g.time` verbatim in the global 52px request-row time column (44px on smaller screens).

This presentation-only correction scopes responsive layout to Guest requests + promises. Zoned ISO timestamps render as a Mexico City calendar date and clock with an explicit CDMX label; the exact unchanged source remains in the semantic time element and tooltip. Legacy clock-only, unzoned and unknown labels are preserved rather than assigned an invented date/time zone. No guest records, status, source requests, polling or permissions change. Other Guest Intelligence sections are untouched.

Local evidence: three timestamp tests cover zoned source preservation, midnight rollover, offsets and legacy/missing labels. A geometry test loads the actual existing and scoped CSS at 1440/1024/768/390, checking timestamp/detail/status overlap, clipping and horizontal overflow. Full suite 1001 PASS, build PASS, full browser suite 15/15 PASS. This independent branch starts from the released PR115 baseline; it does not include the eight pending PR116 maintenance tests, explaining the different total.

The geometry test is a synthetic local rendering, not hosted Operator Acceptance. Exact candidate Preview, actual-route visual verification, refresh and another relevant authorized role remain pending. Production unchanged. Do not mark the workbook item Completed before those checks.
