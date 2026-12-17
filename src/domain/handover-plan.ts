import type {Requirement} from './requirement';
import type {ScheduleAssignment,ToolsState,ToolFunction} from './tools';
import {scheduleInterval,weekStartForDate,scheduleEndDate} from './schedule-roster';
import {standingLink} from './staff-identity';
import {HANDOVER_PROPERTY} from './handover-context';

type Work=Pick<Requirement,'ownerFunction'|'propertyId'|'assignedPersonId'>;
export type RecipientOption={id:string;name:string;shift:string};
export type HandoverPlan={
 kind:'OPS'|'NEXT'|'CHOOSE'|'GAP'|'BLOCKED';
 message:string;
 options:RecipientOption[];
};
export type HandoverDirectory=ReadonlyArray<{id:string;displayName:string;active:boolean;operational:boolean;auth?:{active:boolean};bindingIssue?:string;primaryFunction?:string}>;
export const blockedPlan=(message:string):HandoverPlan=>({kind:'BLOCKED',message,options:[]});
const departments=new Map<string,ToolFunction>([
 ['front desk','Front Desk'],['reception','Front Desk'],['front desk lead','Front Desk'],
 ['bar','Bar'],['cleaning','Cleaning'],['housekeeping','Cleaning'],['cleaning lead','Cleaning'],
 ['night reception','Front Desk'],['night','Night'],['night staff','Night'],['night guard','Night'],['maintenance','Maintenance'],
 ['activities','Activities'],['activity','Activities'],['events','Activities']
]);
const ops=new Set(['management','house manager','responsible for house','house responsible','manager on duty','duty manager','house lead','general manager','operations manager','operations','ops','owner','operational oversight','bar manager','reception manager']);
const dayLabel=(date:string)=>new Date(date+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'});
const timeLabel=(r:ScheduleAssignment)=>dayLabel(r.date)+' · '+r.start+'–'+r.end+(scheduleEndDate(r)!==r.date?' (+1 day)':'');
const byName=(a:RecipientOption,b:RecipientOption)=>a.name.localeCompare(b.name);

// All times are Mexico City wall minutes, just as in Schedule, including shifts across weeks.
export function handoverPlan(work:Work,state:Partial<ToolsState>,people:HandoverDirectory,clock:{date:string;minute:number},scheduleAccess=true):HandoverPlan{
 if(work.propertyId!==HANDOVER_PROPERTY)return blockedPlan('This handover is outside Apapacho.');
 const key=work.ownerFunction.trim().toLowerCase().replace(/[_-]+/g,' ');
 const owner=work.assignedPersonId;
 const oversight=owner&&(['overall','front-desk','bar','operations'] as const).some(role=>standingLink(state.standingResponsibilityLinks,HANDOVER_PROPERTY,role)?.personId===owner);
 // Match House Coverage. A dated House Manager assignment replaces the standing
 // responsible person for that calendar date, even before the shift starts.
 const datedHouse=(state.scheduleAssignments??[]).filter(row=>
  row.status==='PUBLISHED'&&row.date===clock.date&&row.function==='Management'&&
  /^(house responsible|responsible for house|house manager)$/i.test(row.position.trim())&&scheduleInterval(row));
 const houseManager=owner&&(datedHouse.length?datedHouse.some(row=>row.personId===owner):
  standingLink(state.standingResponsibilityLinks,HANDOVER_PROPERTY,'house')?.personId===owner);
 const linked=people.filter(p=>p.active&&p.operational&&p.auth?.active&&!p.bindingIssue&&p.id!==owner);
 if(ops.has(key)||oversight||houseManager){
  const options=linked.map(p=>({id:p.id,name:p.displayName,shift:p.primaryFunction||''})).sort(byName);
  return options.length?{kind:'OPS',message:'Choose who will cover this item during the absence. The standing role stays the same.',options}:blockedPlan('No other active staff account can receive this work.');
 }
 const dept=departments.get(key);
 if(!dept)return blockedPlan('Confirm this work’s department before handing it over.');
 if(!scheduleAccess)return blockedPlan('A manager with schedule access must confirm the next shift.');
 if(!Array.isArray(state.scheduleAssignments))return blockedPlan('Schedule unavailable. Refresh before handing over.');
 const now=Date.parse(clock.date+'T00:00Z')/60000+clock.minute;
 const shifts=state.scheduleAssignments.flatMap(row=>{
  if(row.status!=='PUBLISHED')return [];
  // The roster lists both overnight Reception and the guard under Night.
  // Match the position before the optional date label, never a name or time.
  const reception=row.function==='Night'&&/^(night reception|reception|front desk|night front desk)$/i.test(row.position.split('·',1)[0].trim());
  if((reception?'Front Desk':row.function)!==dept)return [];
  const week=state.schedulePublications?.[weekStartForDate(row.date)];
  if(week&&week.status!=='PUBLISHED')return [];
  const interval=scheduleInterval(row);
  return interval?[{...interval,row}]:[];
 });
 const current=shifts.filter(s=>owner&&s.row.personId===owner&&s.start<=now&&now<s.end);
 if(new Set(current.map(s=>s.end)).size>1)return blockedPlan('The outgoing shifts overlap. Check the end time in Schedule.');
 const boundary=current[0]?.end??now;
 const others=shifts.filter(s=>s.end>boundary&&(!owner||s.row.personId!==owner)&&s.start<=boundary+1440);
 const start=Math.max(boundary,Math.min(...others.map(s=>s.start)));
 if(!Number.isFinite(start))return blockedPlan('No other published '+dept+' shift covers the handover or starts within 24 hours. Check Schedule.');
 const next=others.filter(s=>s.start<=start&&start<s.end);
 const options:RecipientOption[]=[];
 for(const s of next){
  const person=linked.find(p=>p.id===s.row.personId);
  if(!person)continue;
  const prior=options.find(p=>p.id===person.id);
  if(!prior)options.push({id:person.id,name:person.displayName,shift:timeLabel(s.row)});
  else if(prior.shift!==timeLabel(s.row))return blockedPlan('Overlapping shift times for the same person. Check Schedule.');
 }
 options.sort(byName);
 if(!options.length)return blockedPlan('The next '+dept+' shift needs an active, linked staff account. Check Schedule and People.');
 const gap=start>boundary;
 const incomplete=next.some(s=>!options.some(p=>p.id===s.row.personId));
 if(gap||incomplete||options.length>1){
  const message=[gap?'Coverage gap before the next shift.':'',incomplete?'Some shifts have no linked account.':'',options.length>1?'Shifts overlap.':'','Confirm the '+dept+' recipient.'].filter(Boolean).join(' ');
  return {kind:gap?'GAP':'CHOOSE',message,options};
 }
 return {kind:'NEXT',message:dept+(current.length?' · Next shift':' · On shift now'),options};
}
