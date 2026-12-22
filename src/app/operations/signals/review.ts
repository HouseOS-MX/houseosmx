import type {HouseSignal} from '@/server/three-s-read';
import type {ManualSignal} from '@/server/manual-signals';
import {HOUSE_TIME_ZONE} from '@/domain/operating-day';

const localDay = new Intl.DateTimeFormat('sv-SE',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const rank = {CRITICAL:0,ATTENTION:1,WATCH:2,INFO:3};

export function subjectDay(row:HouseSignal){
 const m=row.metrics_json;
 if(row.signal_key.startsWith('event-readiness:')){
  const start=m.startAt;
  return typeof start==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(start) && Number.isFinite(Date.parse(start))
   ? localDay.format(new Date(start)) : null;
 }
 const day=m.subjectDate ?? m.birthdayDate ?? m.serviceDate;
 return typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
  && new Date(day).toISOString().slice(0,10)===day ? day : null;
}

export function reviewSignals(rows:HouseSignal[],today:string){
 const groups={warnings:[] as HouseSignal[],watch:[] as HouseSignal[],positive:[] as HouseSignal[],
  information:[] as HouseSignal[],history:[] as HouseSignal[]};
 for(const row of rows){
  if(row.signal_key.startsWith('manual-review:') || row.metrics_json.manual!==undefined)continue;
  const date=subjectDay(row);
  if(row.severity==='CRITICAL'||row.severity==='ATTENTION')groups.warnings.push(row);
  else if(date && date<today)groups.history.push(row);
  else if(row.polarity==='STRENGTH')groups.positive.push(row);
  else if(row.status==='WATCHING'||row.severity==='WATCH'||row.polarity==='RISK')groups.watch.push(row);
  else groups.information.push(row);
 }
 const priority=(a:HouseSignal,b:HouseSignal)=>rank[a.severity]-rank[b.severity]||
  (subjectDay(a)??'9999').localeCompare(subjectDay(b)??'9999');
 groups.warnings.sort(priority);
 groups.watch.sort(priority);
 groups.history.sort((a,b)=>subjectDay(b)!.localeCompare(subjectDay(a)!));
 return groups;
}

export function feedbackReview(rows:ManualSignal[]){
 const open=rows.filter(s=>s.status==='WATCHING'||s.status==='ACTIVE');
 const history=rows.filter(s=>s.status==='RESOLVED'||s.status==='DISMISSED');
 const buckets=new Map<string,ManualSignal[]>();
 for(const row of open){
  const key=JSON.stringify([row.domain,row.title.trim().toLowerCase().replace(/\s+/g,' ')]);
  const bucket=buckets.get(key)??[];
  bucket.push(row);
  buckets.set(key,bucket);
 }
 const repeats=Array.from(buckets.values()).map(items=>({
  items, sources:new Set(items.map(item=>item.metrics_json.manual.sourceId).filter(Boolean)).size,
 })).filter(group=>group.sources>1).sort((a,b)=>b.sources-a.sources);
 return {open,history,repeats};
}
