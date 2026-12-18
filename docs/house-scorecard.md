# House Scorecard

Open **Tools → Reports → House Scorecard** with Apapacho access to Reports, financial, guest, operations and event reports, Owner Financial Pulse, House Overview and guest cases. The server verifies all of these before reading evidence. Manager checks require House Manager Daily. Only viewers who also have Guest Sensitive Data can see closing text. Staffing uses published shifts and requires property schedule access. Bed checks and brief times require the respective housekeeping report and briefing grants. Print / Save PDF requires Report Export.

Use the Friday–Thursday preset for the most recent Thursday on or before today, or enter 1–31 dates and select Generate. Reopening the URL uses those dates. A service night closes at 07:00 the following day in Mexico City. Open dates appear in the selection and are excluded from the calculations. Select **Supporting detail** for the underlying measures. The weekly print layout targets one scorecard page and four detail pages. Longer selections and long event lists may need extra pages.

## Independent sources

Apapacho journeys and PULSE have separate, labeled dates. They do not follow the date selector. A House score incorporating these windows is a blended review, unsuitable for comparing two historic weeks as though both measures were week-specific.

The read-only server can consume the private document `house-scorecard-reference-v1:<propertyId>` when available. The separate Apapacho sync also saves closed daily review counts, score totals and anonymous scores in tenths in `house-scorecard-hostelworld-v1:<propertyId>`. The report reads scores for the selected closed days only. Older totals remain usable without individual ratings. Without that source, use **Guest Journeys & Social Rank → Load aggregate JSON**. The download there gives the input shape. The local preview replaces only the supplied sections and is always labeled provisional. The file stays in browser memory until a refresh, account change or navigation away. Do not include any guest names or identifiers.

- For `journey`, supply dates in YYYY-MM-DD format and the Apapacho row of the journeys summary. Use the unique actual guests count and the number who completed onward stays. Use Apapacho only. The combined CDMX Overview count is unsuitable.
- For `social`, supply one entry for every day of the independent PULSE window in chronological order, up to 31 closed calendar dates. Use the numeric floor of each public badge, such as 40 for “40+ staying”. Supply Apapacho separately and nine rivals. Use null for missing badges, including all missing badges on an unobserved day. A scan needs Apapacho and at least one numeric rival. First place includes ties.
- The optional `openBadge` has the same shape as one scan. It appears on its own date for context only, earns no points and disappears on later dates.
- Use null for an unavailable section. Do not enter zeros to represent missing evidence. The parser checks structure, dates and counts. Operators remain responsible for the provenance of local files.

## Scoring and limits

Each of Rooms, Bar, Front Desk, Activities and Social contributes one fifth before rounding. Missing whole components leave the House total open. Partial readings and open dates are flagged. The public Hostelworld rating and guest complaints carry no points.

Social is half the first-place share on comparable PULSE scans (ties count) and half the mean of new Apapacho Hostelworld review scores first seen on the selected closed report dates in Mexico City. Changing the PULSE window does not change the reviews. Each review has equal weight regardless of day. First observation can differ from publication. Missing coverage or no reviews leaves Social and the House score unavailable. A local file cannot supply review scores.

Rooms uses the seven current display bands with 0 below, 5 within and 10 above. It needs closed Cloudbeds occupancy and report 110 records. When the primary occupancy reading is missing, a verified closed daily financial record for that same date can supply occupancy. Bar uses the current target on finished service-night checks and counts paid drink units including soft drinks. Unknown product groups or incomplete overnight item evidence can leave coverage unavailable. The counter gets 10 if all closed nights make target. Otherwise every miss needs a positive drink denominator and counter history, and the score is ten times the share reaching 90%. Front Desk uses matched check-ins with DOB and Apapacho journeys against a 5% goal, capped at 10. Activities uses required promotion logs and debriefs on published events. Unlinked shifts are separate. Logs do not prove attendance or execution.

The four supporting sections show executive results and social density, rooms and guest experience, bar and activities, then operations and handover. Prior results use the nearest earlier non-overlapping block of matching weekdays. Room rates use total revenue divided by the corresponding total sold or available inventory. Published event records govern activities. Unlinked schedule labels are displayed separately. Current signals and historical manager notes are context only. Longer notes remain available, even when they take an extra printed page.

No provider refresh, data write, external sharing or release is initiated by generating a scorecard.
