import type {CalendarEvent,EventDepartmentWork,EventPlan,EventSuccessMeasure,ToolsState} from './tools';
import {sameBuilderRecord as same} from './event-builder-save-recovery';

export type PlanChoice='mine'|'saved';
type Conflict={label:string;mine:string;saved:string;allowMine:boolean};
type Group<T>=[string,...(keyof T)[]];
const brief:Group<EventPlan>[]=[
 ['Intention','intention'],['Guest promise','guestPromise'],['Guest access and security','guestAccess','securityPlan'],
 ['What to avoid','antiStandards'],['Apapacho expression','propertyExpression'],['Guest experience','experienceStandards'],
 ['Decision rules','decisionRules'],['Readiness','dependencies'],['Contingencies','contingencies'],['Content capture','contentCapture'],
 ['Close conditions','closeConditions'],['Planning notes','notes']
];
const action:Group<EventDepartmentWork>[]=[
 ['Required outcome','task'],['Assignment','department','owner','supportingDepartments'],['Timing','stage','phase','daysBefore','scheduledAt'],
 ['Execution requirement','executionRequired','executionExclusionReason'],['Workstream','workstream','workstreamOwner'],
 ['Depends on','dependencyIds','dependencyImpact'],['Instructions','note'],['Progress','status','blockedReason','evidence']
];
const target:Group<EventSuccessMeasure>[]=[
 ['Target','name','unit','metric','target','successThreshold','planningAssumptions','measurementScope','numerator','denominator','intendedActualSource']
];

function describe(value:unknown,plan:EventPlan):string{
 if(!value||typeof value!=='object')return String(value??'Empty');
 const parts=Object.entries(value).filter(([key,v])=>!['humanAttribution','id','sourceActionId'].includes(key)&&v!==undefined&&v!=='');
 return parts.map(([key,v])=>{
  const label=key.replace(/[A-Z]/g,c=>' '+c.toLowerCase());
  const text=Array.isArray(v)?v.map(id=>key==='dependencyIds'?plan.departmentWork?.find(row=>row.id===id)?.task||'Missing action':id).join(' · '):String(v);
  return parts.length===1&&Object.keys(value).length===1?text:label+' — '+text;
 }).join('\n')||'Empty';
}

export function latestBuilderPlan(state:ToolsState,event:CalendarEvent,canPublish:boolean){
 const events=state.calendarEvents.filter(row=>row.id===event.id),current=events[0];
 const plans=state.eventPlans.filter(row=>row.eventId===event.id),saved=plans[0];
 if(events.length!==1||current.date!==event.date||current.type!==event.type||current.briefArchive||current.status==='ARCHIVED'||
    plans.length!==1||saved.status==='ARCHIVED'||state.eventPlans.filter(row=>row.id===saved.id).length!==1)
  throw Error('The saved event moved, was archived or could not be identified. Your draft is still here.');
 if(saved.status==='PUBLISHED'&&!canPublish)throw Error('This plan now requires publishing access. Your draft is still here.');
 return saved;
}

/** Start with the shared record. Overlay only editable planning fields, keeping
 * live results, attribution and status. Review related fields as a unit. */
export function reviewBuilderPlan(base:EventPlan,local:EventPlan,saved:EventPlan){
 if([local,saved].some(p=>!p.id||p.id!==base.id||!p.eventId||p.eventId!==base.eventId)||saved.status==='ARCHIVED')
  throw Error('The original plan could not be matched. Your draft is still here.');
 const conflicts:Conflict[]=[],changes:((plan:EventPlan)=>void)[]=[];
 function merge<T extends object>(before:T,mine:T,current:T,groups:Group<T>[],locate:(p:EventPlan)=>T,prefix=''){
  for(const [label,...keys] of groups){
   const pick=(row:T)=>Object.fromEntries(keys.map(key=>[key,row[key]]));
   const a=pick(before),b=pick(mine),c=pick(current);
   if(same(b,a)||same(b,c))continue;
   const change=(p:EventPlan)=>Object.assign(locate(p),b);
   if(same(a,c))change(combined);
   else{
    conflicts.push({label:prefix+label,mine:describe(b,local),saved:describe(c,saved),allowMine:true});
    changes.push(change);
   }
  }
 }
 const combined=structuredClone(saved);
 merge(base,local,saved,brief,p=>p);
 function rows<T extends EventDepartmentWork|EventSuccessMeasure>(
  read:(p:EventPlan)=>T[]|undefined,write:(p:EventPlan,rows:T[])=>void,groups:Group<T>[]
 ){
  const index=(p:EventPlan)=>{
   const list=read(p)??[],map=new Map(list.map(row=>[row.id,row]));
   if(map.size!==list.length||list.some(row=>!row.id))throw Error('Duplicate or missing action or target ID. Your draft is still here.');
   return map;
  };
  const old=index(base),newer=index(saved),working=index(local);
  const items=read(combined)??[];
  for(const [id,a] of old){
   const c=newer.get(id);
   if(working.has(id)||!c)continue;
   if(same(a,c))items.splice(items.findIndex(row=>row.id===id),1);
   else{
    // Do not remove work that has since been edited or completed.
    conflicts.push({label:'task' in c?c.task:c.name,mine:'Removed',saved:describe(c,saved),allowMine:false});
    changes.push(()=>{});
   }
  }
  let previous:T|undefined;
  for(const [id,mine] of working){
   const a=old.get(id),c=newer.get(id);
   if(!a&&!c){
    const at=previous?items.findIndex(row=>row.id===previous!.id):-1;
    items.splice(at<0?items.length:at+1,0,structuredClone(mine));
    write(combined,items);
   }else if(!same(a,mine)&&!same(mine,c)){
    const label='task' in mine?mine.task:mine.name;
    if(!a||!c||('sourceActionId' in a?a.sourceActionId:undefined)!==('sourceActionId' in c?c.sourceActionId:undefined)){
     conflicts.push({label:label||'Action or target',mine:describe(mine,local),saved:c?describe(c,saved):'Removed',allowMine:false});
     changes.push(()=>{});
    }else merge(a,mine,c,groups,p=>read(p)!.find(row=>row.id===id)!,label+' · ');
   }
   previous=mine;
  }
 }
 rows(p=>p.departmentWork,(p,items)=>{p.departmentWork=items},action);
 rows(p=>p.successMeasures,(p,items)=>{p.successMeasures=items},target);
 return {conflicts,apply(choices:PlanChoice[]){
  const result=structuredClone(combined);
  conflicts.forEach((item,i)=>{
   if(choices[i]==='saved')return;
   if(choices[i]!=='mine'||!item.allowMine)throw Error('Review each difference first.');
   changes[i](result);
  });
  return result;
 }};
}
