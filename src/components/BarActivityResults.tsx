import {barTotal,type BarReportDay as Day,type BarReportEvent as Event} from '@/domain/bar-performance-report';

const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const money=(n:number)=>'MX$'+fmt.format(n);
const date=(day:Day)=>new Date(day.date+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});

function roster(days:Day[],department:string){
 const rows=days.flatMap(day=>day.roster??[]).filter(s=>s.function===department);
 const names=[...new Set(rows.map(r=>r.person?.trim()||'Unconfirmed'))];
 const missing=days.filter(d=>d.roster==null).length;
 if(missing===days.length)return 'Roster unavailable';
 return (names.join(', ')||'None listed')+(missing?' · '+missing+' nights unavailable':'');
}

export function Teams({days,label}:{days:Day[];label:string}){
 const night=days.some(d=>d.roster?.some(s=>s.function==='Night'));
 return <div><h4>{label} · Scheduled team</h4>
  <div><b>Front Desk</b> · {roster(days,'Front Desk')}</div>
  <div><b>Bar</b> · {roster(days,'Bar')}</div>
  {night&&<div><b>Night</b> · {roster(days,'Night')}</div>}
 </div>;
}

// Use only whole POS hours within the scheduled window. Never allocate
// a partial hour, or call sales made during an activity sales caused by it.
export function activityWindow(day:Day,event:Event){
 const minutes=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
 const start=minutes(event.start),end=minutes(event.end);
 if(start===null||end===null||start===end||day.net==null)return null;
 const from=Math.ceil((start<420?start+1440:start)/60);
 const to=Math.floor((end<420?end+1440:end)/60);
 if(to<=from)return null;
 const hours=day.hours.filter(h=>{const t=h.hour<7?h.hour+24:h.hour;return t>=from&&t<to});
 if(hours.length!==to-from||new Set(hours.map(h=>h.hour)).size!==hours.length)return null;
 const net=barTotal(hours,h=>h.net);
 const clock=(n:number)=>String(n%24).padStart(2,'0')+':00';
 return net==null?null:clock(from)+'–'+clock(to)+' · '+money(net);
}

const amount=(event:Event)=>{
 const result=event.result;
 if(result?.barRevenue==null)return 'unconfirmed';
 const basis=result.basis==='GROSS_BEFORE_DISCOUNTS'?' gross':result.basis==='NET_FINISHED_ORDER_SALES'?' net':' (basis unknown)';
 return money(result.barRevenue)+basis;
};
function ActivityRow({day,event}:{day:Day;event:Event}){
 const window=activityWindow(day,event);
 const participants=event.result?.participants;
 return <div className="bar-activity-row">
  <b>{date(day)} · {event.title}</b> · Lead {event.lead||'unconfirmed'}
  <div>Participants {participants??'unconfirmed'} · Attributed bar sales {amount(event)}</div>
  {window&&<div>All bar sales {window}</div>}
  {event.allInvites>0&&<div>Promotion tasks completed · {event.doneInvites}/{event.allInvites}</div>}
 </div>;
}

export function compareActivity(a:Day[],b:Day[]){
 const events=(days:Day[])=>days.flatMap(d=>d.events??[]);
 const x=events(a),y=events(b);
 if([...a,...b].some(d=>!d.events?.length)||!x.length||!y.length)return null;
 const title=x[0].title.trim();
 if([...x,...y].some(e=>e.title.trim()!==title||e.type!==x[0].type))return null;
 const average=(series:Event[],key:'participants'|'barRevenue')=>{
  const total=barTotal(series,e=>e.result?.[key]??null);
  return total==null?null:total/series.length;
 };
 const pa=average(x,'participants'),pb=average(y,'participants');
 const sa=average(x,'barRevenue'),sb=average(y,'barRevenue');
 const basis=x[0].result?.basis;
 const comparable=basis&&[...x,...y].every(e=>e.result?.basis===basis);
 const per=x.length+y.length>2?' per event':'';
 const attendance=pa==null||pb==null?'Participant counts are incomplete.':
  'Participants'+per+' went from '+fmt.format(pa)+' to '+fmt.format(pb)+'.';
 const revenue=sa==null||sb==null?'Bar sales attributed to the activity are unconfirmed for one or both selections.':
  comparable?'Attributed bar sales'+per+' went from '+money(sa)+' to '+money(sb)+' ('+(basis==='GROSS_BEFORE_DISCOUNTS'?'gross':'net')+').':
  'The revenue basis is missing or differs between events.';
 return title+' · '+attendance+' '+revenue;
}

export function ActivityResults({a,b,summarized}:{a:Day[];b:Day[];summarized:boolean}){
 const rows=[...a,...b].flatMap(d=>(d.events??[]).map((e,i)=><ActivityRow key={d.date+'-'+i} day={d} event={e}/>));
 if(!rows.length)return null;
 const recap=summarized?null:compareActivity(a,b);
 return <>
  {recap&&<p>{recap}</p>}
  {rows.length>4?<details><summary>Results by date ({rows.length})</summary>{rows}</details>:rows}
  <p className="bar-analysis-note">All bar sales include everyone buying during the full hours shown. Only the debrief can attribute sales to an activity.</p>
 </>;
}
