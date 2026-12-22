import {authorizeDataAccess} from '@/server/data-access';
import {readTurnoverSheet,readTurnoverReprint} from '@/server/turnover-sheet';
import {HOUSE_TIME_ZONE, operatingDateFor} from '@/domain/operating-day';
import {turnoverTrainingClock} from '@/domain/turnover-training';
import {TURNOVER_SHEET_MINUTE,turnoverSheetTime} from '@/domain/turnover-sheet-time';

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
    let originalLink='';
    let status=200, body:string, hasOriginal=false;
    try {
        const sheet=await readTurnoverSheet(date);
        if (sheet) {
            // Existing sheets predate the separate 11:30 schedule.
            const originalTime=sheet.scheduledMinute===undefined?'11':turnoverSheetTime(sheet.scheduledMinute);
            originalLink=`<a href="?view=original">View original ${originalTime} a.m. sheet</a>`;
            hasOriginal=true;
            const report=original
                ? {sourceAsOf:sheet.capturedAt,excluded:[],review:sheet.review??[],partial:sheet.partial,
                    condition:(sheet.condition??[]).map(row=>({...row,added:false})),beds:[...sheet.beds].sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(label=>({label,added:false}))}
                : await readTurnoverReprint(sheet);
            if(summary){
                const added=report.beds.filter(bed=>bed.added).length;
                const removed=sheet.beds.length-(report.beds.length-added);
                const checkAdded=report.condition.filter(row=>row.added).length;
                const checkRemoved=(sheet.condition?.length??0)-(report.condition.length-checkAdded);
                return summaryResponse({state:'current',originalTime,added,removed,checkAdded,checkRemoved,review:report.review.length,partial:report.partial,sourceAsOf:report.sourceAsOf});
            }
            const rows=report.beds.map(({label,added})=>`<li><span class="box" aria-hidden="true"></span>${escapeText(label)}${added?` <strong>Added since ${originalTime}</strong>`:''}</li>`).join('');
            const checks=report.condition.map(({label,reason,added})=>`<li><span class="box" aria-hidden="true"></span><span>${escapeText(label)} <small>· ${escapeText(reason)}</small></span>${added?` <strong>Added since ${originalTime}</strong>`:''}</li>`).join('');
            const notes=report.review.map(({label,reason})=>`<p>${escapeText(label)} · ${escapeText(reason)}</p>`).join('');
            const excluded=report.excluded.map(({label,reason})=>`<p>${escapeText(label)} · ${escapeText(reason)}</p>`).join('');
            const print=original?'<button type="button" onclick="window.print()">Print</button>':
                '<form method="get"><input type="hidden" name="print" value="1"><button type="submit">Print current sheet</button></form>';
            body=`<p>${original?`Original ${originalTime} a.m. sheet`:'Current turnover list'} · ${date} · ${time.format(new Date(report.sourceAsOf))} Mexico City</p>
                <nav>${print}${original?'<a href="?">View current sheet</a>':originalLink}</nav>
                <h2>Cleaning Required (${report.beds.length})</h2>
                ${rows?`<ul aria-label="Rooms and beds">${rows}</ul>`:'<p>No released beds on this sheet.</p>'}
                ${!original||sheet.condition?`<h2>Check Condition (${report.condition.length})</h2>
                ${checks?`<p>Check first. Clean only if needed. Leave any guest assignment in place.</p><ul aria-label="Condition checks">${checks}</ul>`:'<p>No condition checks listed.</p>'}`:''}
                ${notes||report.partial||excluded?`<aside><h2>Front Desk only · Do not enter</h2>
                ${notes}${report.partial?'<p>Some units could not be confirmed. Check Cloudbeds before assigning work.</p>':''}
                ${excluded?`<details><summary>Off the work list (${report.excluded.length}) · Show reasons</summary>${excluded}</details>`:''}</aside>`:''}`;
            if(!original && params.get('print')==='1') body+='<script>history.replaceState(null,"",location.pathname);window.addEventListener("load",()=>window.print());</script>';
        } else {
            const clock=turnoverTrainingClock(now)!;
            const upcoming=clock.date===date && clock.minute<TURNOVER_SHEET_MINUTE;
            if(summary)return summaryResponse({state:upcoming?'scheduled':'unavailable'},upcoming?200:503);
            body=upcoming?`<p>The sheet for ${date} is scheduled for ${turnoverSheetTime()} a.m. Mexico City time.</p>`:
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
        summary{cursor:pointer;padding:.5rem 0}h2{font-size:1.05em;break-after:avoid;margin:1.2em 0 .25em}aside{border-top:2px solid;margin-top:1.2em}aside p{margin:.25em 0;font-size:.92em}small{font-size:.9em}li strong{flex:none}li{overflow-wrap:anywhere}
        @page{margin:15mm}@media print{body{max-width:none;margin:0;padding:0;font-size:11pt}nav,details{display:none}h1,p{break-after:avoid}}
        </style></head><body><main><h1>Housekeeping turnover report</h1>${body}</main></body></html>`,{status,headers:{
        'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','vary':'Cookie','x-content-type-options':'nosniff'
    }});
}
