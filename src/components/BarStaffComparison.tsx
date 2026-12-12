import type {BarPerformancePeriod, BarReportDay, BarReportEvent, BarRosterRow} from '@/domain/bar-performance-report';

type Pair = {left?: BarReportDay; right?: BarReportDay};
const dateFormat = new Intl.DateTimeFormat('en-US', {month:'short',day:'numeric',timeZone:'UTC'});
const shortDate = (date:string)=>dateFormat.format(new Date(date+'T12:00Z'));

function dateLabels({left,right}:Pair) {
 const sameYear = left && right && left.date.slice(0,4)===right.date.slice(0,4);
 return [left,right].map((day,index)=>{
  if(!day) return 'No night';
  if(left?.date===right?.date) return (index?'B · ':'A · ')+shortDate(day.date);
  return sameYear ? shortDate(day.date) : day.date;
 });
}

function TableHead({pair,title}:{pair:Pair;title:string}) {
 const [a,b]=dateLabels(pair);
 return <thead><tr><th scope="col">{title}</th><th scope="col">{a}</th><th scope="col">{b}</th></tr></thead>;
}

// Only collapse known schedule labels. Keep each assignment, including split shifts.
const roles:Record<string,string>={
 'Bar opening coverage':'Opening', 'Bar Closing':'Closing', 'Bar volunteer coverage':'Volunteer',
 'Terrace coverage':'Terrace', 'Bar late support':'Late support', 'Night coverage':'Overnight',
 'FD Staff AM':'Staff AM', 'FD Staff PM':'Staff PM', 'FD Volunteer AM':'Volunteer AM', 'FD Volunteer PM':'Volunteer PM'
};
function role(r:BarRosterRow){
 const label=r.position.replace(/\s*·\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}$/i,'').trim();
 return Object.prototype.hasOwnProperty.call(roles,label) ? roles[label] : label||r.function;
}

function StaffCell({day,shifts}:{day?:BarReportDay;shifts:BarRosterRow[]}) {
 if(!day || !shifts.length) return <td>{day?.roster===null?'Unknown':'—'}</td>;
 return <td>{shifts.map((r,i)=><div key={i}>
  {r.person||'Unconfirmed'}
  <small className="bar-shift-detail">{r.position} · {r.date} {r.start}–{r.end}{r.endDate!==r.date?' · ends '+r.endDate:''}</small>
 </div>)}</td>;
}

function delta(a:number|null|undefined,b:number|null|undefined){
 if(a==null || b==null || a===b) return null;
 const n=Number((b-a).toFixed(2));
 if(n===0)return null;
 return <span className="bar-count-change"> ({n>0?'+':''}{n})</span>;
}

function StaffTable({pair}:{pair:Pair}){
 const days=[pair.left,pair.right];
 const shifts=days.flatMap(day=>day?.roster??[]).sort((a,b)=>a.start.localeCompare(b.start));
 const departments=[...new Set(['Bar','Front Desk','Night',...shifts.map(r=>r.function)])];
 return <table aria-label="Planned staffing">
  <TableHead title="Shifts" pair={pair}/>
  <tbody><tr><th scope="row">Published</th>{days.map((day,i)=>
   <td key={i}>{!day?'—':day.roster===null?'Roster history unavailable.':day.roster.length||'None published'}{i===1 && delta(pair.left?.roster?.length,pair.right?.roster?.length)}</td>
  )}</tr></tbody>
  {departments.map(dept=>{
   const positions=[...new Set(shifts.filter(r=>r.function===dept).map(role))];
   if(!positions.length)return null;
   const byDay=days.map(day=>day?.roster?.filter(r=>r.function===dept));
   const [a,b]=byDay.map(rows=>rows?.length);
   return <tbody key={dept}>
    <tr className="bar-shift-group"><th scope="rowgroup">{dept}</th>
     <td>{a??'—'}</td><td>{b??'—'}{delta(a,b)}</td>
    </tr>
    {positions.map(position=><tr key={position}><th scope="row">{position}</th>
     {days.map((day,i)=><StaffCell key={i} day={day} shifts={byDay[i]?.filter(r=>role(r)===position)??[]}/>)}
    </tr>)}
   </tbody>;
  })}
 </table>;
}

const metrics=[['unique','Unique participants'],['average','Average attendance'],['peak','Peak attendance']] as const;
function ActivityTable({pair}:{pair:Pair}){
 const days=[pair.left,pair.right];
 const plans=days.map(day=>[...(day?.events??[])].sort((a,b)=>a.start.localeCompare(b.start)));
 const count=Math.max(1,...plans.map(list=>list.length));
 function activity(day:BarReportDay|undefined,event:BarReportEvent|undefined){
  if(!day)return '—';
  if(day.events===null)return 'History unavailable';
  if(!event)return day.events.length?'—':'None published';
  return <>{event.title}<small>{event.type==='ACTIVITY'?'':event.type+' · '}{event.start}–{event.end}</small></>;
 }
 return <table aria-label="Activities and attendance">
  <TableHead title="Activities" pair={pair}/>
  {Array.from({length:count},(_,index)=>{
   const events=plans.map(list=>list[index]);
   const [a,b]=events;
   const matched=count===1 && a && b && a.title===b.title && a.type===b.type;
   return <tbody key={index}>
    <tr><th scope="row">{count===1?'Activity':'By time · '+(index+1)}</th>
     {days.map((day,i)=><td key={i}>{activity(day,events[i])}</td>)}
    </tr>
    {(a||b)&&<>
     <tr><th scope="row">Scheduled lead</th>{events.map((event,i)=><td key={i}>{event?event.lead||'Unconfirmed':'—'}</td>)}</tr>
     {metrics.map(([key,label])=><tr key={key}><th scope="row">{label}</th>
      <td>{a?a[key]??'Unknown':'—'}</td>
      <td>{b?b[key]??'Unknown':'—'}{matched && delta(a[key],b[key])}</td>
     </tr>)}
     <tr><th scope="row">Debrief</th>{events.map((event,i)=><td key={i}>
      {!event?'—':event.notes?<details onToggle={e=>{
       if(e.currentTarget.open)e.currentTarget.scrollIntoView({block:'nearest'});
      }}><summary>View notes</summary><p>{event.notes}</p></details>:'Not recorded'}
     </td>)}</tr>
    </>}
   </tbody>;
  })}
 </table>;
}

function NightTables({pair}:{pair:Pair}){
 return <><StaffTable pair={pair}/><ActivityTable pair={pair}/></>;
}

export function BarStaffComparison({first,second}:{first:BarPerformancePeriod;second:BarPerformancePeriod}){
 const nights=Math.max(first.days.length,second.days.length);
 return <details className="bar-staff-comparison">
  <summary>Planned staffing and activities</summary>
  <label><input type="checkbox"/> Show shift details</label>
  {Array.from({length:nights},(_,index)=>{
   const pair={left:first.days[index],right:second.days[index]};
   if(nights===1)return <NightTables key={index} pair={pair}/>;
   return <details key={index}><summary>{dateLabels(pair).join(' vs ')}</summary><NightTables pair={pair}/></details>;
  })}
  <p className="policy bar-shift-detail">Counts show published shifts. Actual attendance may differ. Changes are relative to the first night. A debrief is staff feedback, not a causal finding.</p>
 </details>;
}
