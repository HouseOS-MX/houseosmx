# Reporting period truth rules

- Financial and Bar Reports support service-date ranges up to 366 days.
- A one-day range remains valid (`From = To`).
- Financial period totals are assembled from canonical daily Cloudbeds + Parrot facts.
- ADR is total room revenue / occupied room nights; RevPAR is total room revenue / available room nights. Daily ADR/RevPAR values are never simply averaged.
- Last-year comparison uses the equivalent calendar service-date range.
- House revenue targets use explicit management daily/weekly/monthly targets when configured; otherwise they fall back to the configured last-year uplift rule.
- Bar period net sales, gross sales, discounts, orders, items sold and average order are recalculated across the entire selected period.
- Detailed Parrot sold-item/hourly/alcohol-profit analysis is limited to 62 days to protect external rate limits. Longer ranges still retain period sales totals and daily trend.
- Historical alcohol cost remains an estimate against the current supply-price snapshot until purchase-cost history is stored.
- Operational report types remain current snapshots until the permanent operational event/history store can support trustworthy historical ranges.
