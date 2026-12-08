import {authorizeDataAccess} from '@/server/data-access';
import {readTurnoverSheet,readTurnoverReprint} from '@/server/turnover-sheet';
import {HOUSE_TIME_ZONE, operatingDateFor} from '@/domain/operating-day';
import {turnoverTrainingClock, TURNOVER_TRAINING_START_MINUTE} from '@/domain/turnover-training';

export const dynamic='force-dynamic';
const escapeText=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const time=new Intl.DateTimeFormat('en-US',{timeZone:HOUSE_TIME_ZONE,hour:'numeric',minute:'2-digit'});

export async function GET(request:Request) {
    const auth=await authorizeDataAccess(['FRONT_DESK_VIEW']);
    if ('response' in auth) return auth.response;
    const now=new Date(),date=operatingDateFor(now);
    const params=new URL(request.url).searchParams;
    const original=params.get('view')==='original';
    const summary=params.get('view')==='summary';
    const summaryResponse=(data:object,status=200)=>Response.json({date,...data},{status,headers:{'cache-control':'private, no-store',vary:'Cookie'}});
    const originalLink='<a href="?view=original">View original 11 a.m. sheet</a>';
    let status=200, body:string, hasOriginal=false;
    try {
        const sheet=await readTurnoverSheet(date);
        if (sheet) {
            hasOriginal=true;
            const report=original
                ? {sourceAsOf:sheet.capturedAt,beds:[...sheet.beds].sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(label=>({label,added:false}))}
                : await readTurnoverReprint(sheet);
            if(summary){
                const added=report.beds.filter(bed=>bed.added).length;
                const removed=sheet.beds.length-(report.beds.length-added);
                return summaryResponse({state:'current',added,removed,sourceAsOf:report.sourceAsOf});
            }
            const rows=report.beds.map(({label,added})=>`<li><span class="box" aria-hidden="true"></span>${escapeText(label)}${added?' <strong>Added since 11</strong>':''}</li>`).join('');
            const print=original?'<button type="button" onclick="window.print()">Print</button>':
                '<form method="get"><input type="hidden" name="print" value="1"><button type="submit">Print current sheet</button></form>';
            body=`<p>${original?'Original 11 a.m. sheet':'Current turnover list'} · ${date} · ${time.format(new Date(report.sourceAsOf))} Mexico City</p>
                <nav>${print}${original?'<a href="?">View current sheet</a>':originalLink}</nav>
                ${rows?`<ul aria-label="Rooms and beds">${rows}</ul>`:'<p>No rooms or beds on this turnover sheet.</p>'}`;
            if(!original && params.get('print')==='1') body+='<script>history.replaceState(null,"",location.pathname);window.addEventListener("load",()=>window.print());</script>';
        } else {
            const clock=turnoverTrainingClock(now)!;
            const upcoming=clock.date===date && clock.minute<TURNOVER_TRAINING_START_MINUTE;
            if(summary)return summaryResponse({state:upcoming?'scheduled':'unavailable'},upcoming?200:503);
            body=upcoming?`<p>The sheet for ${date} is scheduled for 11:00 a.m. Mexico City time.</p>`:
                `<p>The turnover sheet for ${date} is unavailable. Check again shortly.</p>`;
            if (!upcoming) status=503;
        }
    } catch {
        if(summary)return summaryResponse({state:'unavailable'},503);
        status=503;
        body=hasOriginal?`<p>The current turnover list could not be verified. Please try again.</p><nav><a href="?">Try again</a>${originalLink}</nav>`:'<p>The saved turnover sheet could not be opened. Please try again.</p>';
    }
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Housekeeping turnover report</title><style>
        *{box-sizing:border-box}body{max-width:44rem;margin:2rem auto;padding:0 1rem;font:16px/1.45 system-ui,sans-serif;color:#20201c}h1{font-size:1.55rem;margin:0}p{margin:.5rem 0 1rem}button{font:inherit;padding:.6rem 1.25rem;cursor:pointer}ul{list-style:none;padding:0}li{display:flex;align-items:center;gap:.8rem;border-bottom:1px solid #bbb;padding:.45rem 0;break-inside:avoid}.box{display:inline-block;width:1em;height:1em;border:1px solid;flex:none}
        nav{display:flex;align-items:center;gap:1rem;flex-wrap:wrap}li strong{margin-left:auto;font-size:.85em}
        @page{margin:15mm}@media print{body{max-width:none;margin:0;padding:0;font-size:11pt}nav{display:none}h1,p{break-after:avoid}}
        </style></head><body><main><h1>Housekeeping turnover report</h1>${body}</main></body></html>`,{status,headers:{
        'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','vary':'Cookie','x-content-type-options':'nosniff'
    }});
}
