import {BAR_REPORT_PROPERTY,type BarReportDay} from '@/domain/bar-performance-report';
import {worldBarScope} from '@/domain/world-at-bar';
import {historyEvent,type HistoryRow} from '@/domain/world-bar-history';
import {getSharedDocumentMetadata,readWorldBarEventRows} from './house-store';

const hourMs=3600000;
const startOf=(date:string)=>Date.parse(date+'T07:00:00-06:00');
const iso=(ms:number)=>new Date(ms).toISOString();

/** Bound by both service time and the revision visible when this read began.
 * A later undo is charged to its original hour, even after the game resets. */
export async function savedBarGame(days:BarReportDay[]):Promise<BarReportDay[]>{
 if(!days.length)return days;
 const property=BAR_REPORT_PROPERTY,scope=worldBarScope(property);
 const doc=await getSharedDocumentMetadata(scope);
 if(!doc||doc.scope!==scope||!Number.isSafeInteger(doc.revision)||doc.revision<1)return days;
 const now=Date.now(),closed=days.filter(d=>startOf(d.date)+24*hourMs<=now);
 if(!closed.length)return days;
 const from=iso(Math.min(...closed.map(d=>startOf(d.date))));
 const to=iso(Math.max(...closed.map(d=>startOf(d.date)))+24*hourMs);
 const fence={throughRevision:doc.revision};
 const [first,before,after,late]=await Promise.all([
  readWorldBarEventRows(property,{revision:1,limit:2}),
  readWorldBarEventRows(property,{...fence,occurredBefore:from,revisionOrder:'desc',limit:1}),
  readWorldBarEventRows(property,{...fence,occurredFrom:to,revisionOrder:'asc',limit:1}),
  readWorldBarEventRows(property,{...fence,occurredFrom:to,from,to,limit:1000})
 ]);
 if(first.length!==1||historyEvent(first[0]).action!=='OPEN'||historyEvent(first[0]).revision!==1||late.length>=1000)return days;
 const firstAt=Date.parse(first[0].occurred_at),revision=doc.revision;
 const last=after.length?historyEvent(after[0]).revision-1:doc.revision;
 let cursor=before.length?historyEvent(before[0]).revision:0;
 if(last<cursor||last-cursor>12000||last>doc.revision||firstAt<Date.parse(from)&&!cursor)return days;
 const adds=new Map<string,ReturnType<typeof historyEvent>>();
 function apply(row:HistoryRow,lateUndo=false){
  const e=historyEvent(row),at=Date.parse(e.effectiveAt);
  if(lateUndo&&(e.action!=='UNDO'||e.revision<=last||e.revision>revision))throw Error('Invalid later action');
  if(at<Date.parse(from))return;
  if(at>=Date.parse(to))throw Error('Invalid service window');
  if(e.action==='ADD'){
   if(adds.has(row.id))throw Error('Repeated entry');
   adds.set(row.id,e);
  }
  if(e.action==='UNDO'){
   const original=adds.get(e.entryId!);
   if(!original||e.country!==original.country||e.gameId!==original.gameId||e.revision<=original.revision||at!==Date.parse(original.effectiveAt))throw Error('Unconfirmed reversal');
   adds.delete(e.entryId!);
  }
 }
 while(cursor<last){
  const rows=await readWorldBarEventRows(property,{afterRevision:cursor,throughRevision:last,revisionOrder:'asc',limit:1000});
  if(!rows.length)return days;
  for(const row of rows){
   const occurred=Date.parse(row.occurred_at);
   if(historyEvent(row).revision!==++cursor||cursor>last||occurred<Date.parse(from)||occurred>=Date.parse(to))return days;
   apply(row);
  }
 }
 for(const row of late)apply(row,true);
 const hourly=new Map<number,Map<string,number>>();
 for(const e of adds.values()){
  const key=Math.floor(Date.parse(e.effectiveAt)/hourMs),teams=hourly.get(key)??new Map<string,number>();
  teams.set(e.country!,1+(teams.get(e.country!)??0));hourly.set(key,teams);
 }
 return days.map(d=>{
  if(startOf(d.date)<firstAt||!closed.includes(d))return d;
  const totals=new Map<string,number>();
  let taps=0;
  const hours=d.hours.map(h=>{
   const teams=hourly.get(Date.parse(h.calendarDate+'T00:00:00-06:00')/hourMs+h.hour);
   let count=0;
   teams?.forEach((n,code)=>{count+=n;totals.set(code,n+(totals.get(code)??0));});
   taps+=count;
   return {...h,taps:count,teams:teams?.size??0};
  });
  const gameTeams=[...totals].map(([code,n])=>({code,taps:n})).sort((a,b)=>b.taps-a.taps||a.code.localeCompare(b.code));
  return {...d,hours,taps,gameRevision:revision,gameTeams};
 });
}
