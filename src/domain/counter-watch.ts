import type {ToolsState} from './tools';
import {scheduleInterval,weekStartForDate} from './schedule-roster';
import {standingLink} from './staff-identity';
import {historyEvent,type HistoryRow} from './world-bar-history';

const half=30*60000;
export type Volume={through:number;paid:[number,number,number];priorComplete:boolean};
export type Reminder={paid:number;entries:number;escalated:boolean;through:number};

// Three adjacent half hours, oldest first. Compare two hour-long windows
// ending 30 minutes apart. Zero-value checks never enter these counts.
export function volume(times:number[],through:number,midnight:number):Volume|null{
 if(!Number.isFinite(through-midnight)||through-midnight<2*half||through-midnight>=86400000)return null;
 const paid:Volume['paid']=[0,0,0];
 for(const time of times){
  if(!Number.isFinite(time)||time<midnight||time>through)return null;
  const age=Math.floor((through-time)/half);
  if(age<3)paid[2-age]++;
 }
 return {through,paid,priorComplete:through-midnight>=3*half};
}
const busy=(a:number,b:number)=>a>=5&&b>=5&&a+b>=20;
export function canCheck(v:Volume,now:number){
 return v&&Number.isFinite(v.through)&&now>=v.through&&now-v.through<10*60000&&
  Array.isArray(v.paid)&&v.paid.length===3&&v.paid.every(n=>Number.isSafeInteger(n)&&n>=0)&&busy(v.paid[1],v.paid[2]);
}
export function assess(v:Volume,entries:number[],now:number):Reminder|null{
 if(!canCheck(v,now))return null;
 const [a,b,c]=v.paid,taps=[0,0,0];
 for(const time of entries){
  if(!Number.isFinite(time))return null;
  if(time>v.through)continue;
  const age=Math.floor((v.through-time)/half);
  if(age<3)taps[2-age]++;
 }
 const low=(checks:number,count:number)=>count<=3&&10*count<=checks;
 if(!low(b+c,taps[1]+taps[2])||taps[2]>1||entries.filter(t=>t>v.through).length>=2)return null;
 return {through:v.through,paid:b+c,entries:taps[1]+taps[2],escalated:v.priorComplete===true&&busy(a,b)&&low(a+b,taps[0]+taps[1])&&taps[1]<=1&&c>=8};
}

// Require a continuous audit tail from before the window, across any resets.
// Undo reverses the original tap exactly once. Missing evidence is never zero.
export function entryTimes(anchor:HistoryRow,rows:HistoryRow[],revision:number,from:number){
 const first=historyEvent(anchor);
 if(Date.parse(anchor.occurred_at)>=from||rows.length>=1000||first.revision+rows.length!==revision)return null;
 const adds=new Map<string,ReturnType<typeof historyEvent>>();
 let last=first.revision;
 for(const row of rows){
  const e=historyEvent(row);
  if(e.revision!==++last||Date.parse(row.occurred_at)<from)return null;
  if(e.action==='ADD'){
   if(adds.has(row.id)||row.id!==e.entryId)return null;
   adds.set(row.id,e);
  }
  if(e.action==='UNDO'&&Date.parse(e.effectiveAt)>=from){
   const add=adds.get(e.entryId!);
   if(!add||add.country!==e.country||add.gameId!==e.gameId||add.effectiveAt!==e.effectiveAt)return null;
   adds.delete(e.entryId!);
  }
 }
 return [...adds.values()].map(e=>Date.parse(e.effectiveAt));
}

export function audience(state:Partial<ToolsState>,property:string,userId:string,clock:{date:string;minute:number}){
 const linked=state.people?.filter(p=>p.active&&p.authUserId===userId);
 if(!userId||linked?.length!==1||!linked[0].id)return null;
 const id=linked[0].id,now=Date.parse(clock.date+'T00:00Z')/60000+clock.minute;
 const assignments=(state.scheduleAssignments??[]).filter(s=>{
  if(s.status!=='PUBLISHED'||!scheduleInterval(s))return false;
  const week=state.schedulePublications?.[weekStartForDate(s.date)];
  return !week||week.status==='PUBLISHED';
 });
 const house=assignments.filter(s=>s.date===clock.date&&s.function==='Management'&&/^(house responsible|responsible for house|house manager)$/i.test(s.position.trim()));
 const manager=(house.length?house.some(s=>s.personId===id):standingLink(state.standingResponsibilityLinks,property,'house')?.personId===id)||
  standingLink(state.standingResponsibilityLinks,property,'bar')?.personId===id||
  assignments.some(s=>s.date===clock.date&&s.personId===id&&/^(Bar|Management)$/.test(s.function)&&/^bar manager$/i.test(s.position.trim()));
 const team=assignments.some(s=>{
  if(s.personId!==id||s.function!=='Bar')return false;
  const shift=scheduleInterval(s)!;
  return shift.start<=now&&now<shift.end;
 });
 return {team,manager};
}
