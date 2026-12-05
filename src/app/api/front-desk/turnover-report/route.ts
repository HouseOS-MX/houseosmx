import {authorizeDataAccess} from '@/server/data-access';
import {readTurnoverSheet} from '@/server/turnover-sheet';
import {HOUSE_TIME_ZONE, operatingDateFor} from '@/domain/operating-day';
import {turnoverTrainingClock, TURNOVER_TRAINING_START_MINUTE} from '@/domain/turnover-training';

export const dynamic='force-dynamic';
const escapeText=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const time=new Intl.DateTimeFormat('en-US',{timeZone:HOUSE_TIME_ZONE,hour:'numeric',minute:'2-digit'});

export async function GET() {
    const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);
    if ('response' in auth) return auth.response;
    const now=new Date(),date=operatingDateFor(now);
    let status=200, body:string;
    try {
        const sheet=await readTurnoverSheet(date);
        if (sheet) {
            const rows=sheet.beds.map(label=>`<li><span class="box" aria-hidden="true"></span>${escapeText(label)}</li>`).join('');
            body=`<p>${date} · ${time.format(new Date(sheet.capturedAt))} Mexico City</p>
                <button type="button" onclick="window.print()">Print</button>
                ${rows?`<ul aria-label="Rooms and beds">${rows}</ul>`:'<p>No rooms or beds on this turnover sheet.</p>'}`;
        } else {
            const clock=turnoverTrainingClock(now)!;
            const upcoming=clock.date===date && clock.minute<TURNOVER_TRAINING_START_MINUTE;
            body=upcoming?`<p>The sheet for ${date} is scheduled for 11:00 a.m. Mexico City time.</p>`:
                `<p>The turnover sheet for ${date} is unavailable. Check again shortly.</p>`;
            if (!upcoming) status=503;
        }
    } catch {
        status=503;
        body='<p>The saved turnover sheet could not be opened. Please try again.</p>';
    }
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Housekeeping turnover report</title><style>
        *{box-sizing:border-box}body{max-width:44rem;margin:2rem auto;padding:0 1rem;font:16px/1.45 system-ui,sans-serif;color:#20201c}h1{font-size:1.55rem;margin:0}p{margin:.5rem 0 1rem}button{font:inherit;padding:.6rem 1.25rem;cursor:pointer}ul{list-style:none;padding:0}li{display:flex;align-items:center;gap:.8rem;border-bottom:1px solid #bbb;padding:.45rem 0;break-inside:avoid}.box{display:inline-block;width:1em;height:1em;border:1px solid;flex:none}
        @page{margin:15mm}@media print{body{max-width:none;margin:0;padding:0;font-size:11pt}button{display:none}h1,p{break-after:avoid}}
        </style></head><body><main><h1>Housekeeping turnover report</h1>${body}</main></body></html>`,{status,headers:{
        'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','vary':'Cookie','x-content-type-options':'nosniff'
    }});
}
