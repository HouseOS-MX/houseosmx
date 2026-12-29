type PartnerTimeline = {
  title: string;
  date: string;
  location: string;
  rows: Array<{ team: string; at?: string; task: string }>;
};

const escapeText = (text: string) => text.replace(/&/g,'&amp;').replace(/</g,'&lt;')
  .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

// The brief already contains Mexico City wall times. Do not shift them to the
// operator's time zone or collapse after-midnight work onto the opening date.
const dayFormat = new Intl.DateTimeFormat('en-US', {
  weekday:'long', month:'long', day:'numeric', year:'numeric', timeZone:'UTC',
});
function dayLabel(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const date = new Date(day+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day ? dayFormat.format(date) : '';
}

const styles = `
@page {
  size: A4 portrait;
  margin: 15mm 16mm 19mm;
  @bottom-left { font: bold 8pt Arial, sans-serif; color: #635b53; letter-spacing: 1pt; content: "APAPACHO   /   EVENT TIMELINE"; }
  @bottom-right { font: bold 8pt Arial, sans-serif; color: #635b53; letter-spacing: 1pt; content: counter(page) "   /   " counter(pages); }
}
* { box-sizing: border-box }
body { margin: 0 auto; max-width: 178mm; color: #242320; font: 11pt/1.4 Arial, sans-serif; overflow-wrap: anywhere }
header { border-top: 1.25mm solid #ce4a27; padding: 4mm 0 2mm; break-after: avoid }
.mast { display: flex; justify-content: space-between; align-items: baseline }
.brand { font: bold 13pt Arial, sans-serif; letter-spacing: -.5pt }
.label, .team { font: bold 8.5pt/1.3 Arial, sans-serif; letter-spacing: 1pt; text-transform: uppercase; color: #a43818 }
h1 { margin: 7mm 0 2mm; font-size: 30pt; letter-spacing: -1.2pt; line-height: 1.06 }
p { margin: 0; orphans: 3; widows: 3 }
.meta { color: #534d46; font-size: 10.5pt }
h2 { margin: 0; padding: 6mm 0 2mm; border-bottom: .45mm solid #28251f; font-size: 13pt; letter-spacing: -.2pt; break-after: avoid }
article { break-inside: avoid; page-break-inside: avoid }
.row { display: flex; align-items: flex-start; gap: 5mm; padding: 3.2mm 0; border-bottom: .25mm solid #d5cfc4 }
.clock { flex: 0 0 18mm; font: bold 13pt/1.15 "Courier New", monospace; letter-spacing: -.5pt; font-variant-numeric: tabular-nums }
.team { flex: 0 0 33mm; padding-top: .5mm; letter-spacing: .45pt }
.task { flex: 1; min-width: 0; white-space: pre-wrap }
@media screen { body { padding: 6mm } }
@media screen and (max-width: 520px) {
  .row { flex-wrap: wrap; gap: 2mm }
  .team { flex: 1 }
  .task { flex-basis: 100% }
}
`;

/** Render only the selected partner fields, preserving the reviewed order. */
export function partnerPrintHtml({title, date, location, rows}: PartnerTimeline): string {
  let previous: string | undefined;
  const entries = rows.map(({at,team,task}) => {
    const match = /^(\d{4}-\d{2}-\d{2})T([01]\d:[0-5]\d|2[0-3]:[0-5]\d)$/.exec(at || '');
    const day = match ? dayLabel(match[1]) : '';
    const clock = day && match ? match[2] : 'TBC';
    const heading = day === previous ? '' : `<h2>${day || 'Time to confirm'}</h2>`;
    previous = day;
    return `<article>${heading}<div class="row"><span class="clock">${clock}</span>
      <span class="team">${escapeText(team)}</span><p class="task">${escapeText(task)}</p></div></article>`;
  }).join('');
  const metadata = [dayLabel(date) || 'Date to confirm', location, 'Mexico City time']
    .filter(Boolean).map(escapeText).join(' &nbsp;·&nbsp; ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeText(title)} · Event timeline</title><style>${styles}</style></head>
    <body><header><div class="mast"><span class="brand">APAPACHO</span><span class="label">Event timeline</span></div>
    <h1>${escapeText(title)}</h1><p class="meta">${metadata}</p></header>
    <main>${entries || '<p>No tasks selected.</p>'}</main></body></html>`;
}
