import {BUSINESS_PLAN_PROPERTY,type PlannerProgressReview} from './business-plan';
import {dayInMexico} from './owner-interventions';

type Task=PlannerProgressReview['currentTasks'][number];
export type PlanReading={observedAt:string;total:number;tasks:Task[]};
export type LivePlan={
 readAt:string;from:string|null;through:string|null;
 planner:PlannerProgressReview|null;stale:boolean;
 outcomes:{area:string;result:string;next:string}[];
};

function validTask(t:Task){
 return t&&typeof t.title==='string'&&t.title.trim().length>0&&t.title.length<=512&&
  Number.isInteger(t.percentComplete)&&t.percentComplete>=0&&t.percentComplete<=100&&
  (t.finish===null||typeof t.finish==='string'&&/^20\d\d-\d\d-\d\d$/.test(t.finish)&&
   Number.isFinite(Date.parse(t.finish))&&new Date(t.finish).toISOString().slice(0,10)===t.finish);
}
export function plannerReading(state:unknown,now:Date):PlannerProgressReview|null{
 const data=state as {version:number;propertyId:string;period:string;current:PlanReading};
 if(data?.version!==1||data.propertyId!==BUSINESS_PLAN_PROPERTY||data.period!=='2026-Q4')return null;
 const reading=data.current;
 if(!reading||!Array.isArray(reading.tasks)||!reading.total||reading.total!==reading.tasks.length||
   !reading.tasks.every(validTask)||typeof reading.observedAt!=='string'||!Number.isFinite(Date.parse(reading.observedAt))||
   Date.parse(reading.observedAt)>now.getTime()||Date.parse(reading.observedAt)<Date.parse('2026-12-01T14:32:06.171Z'))return null;
 const {observedAt,total}=reading;
 const today=dayInMexico(now);
 // Preserve both handoffs even when their titles match. Never send source row metadata to the browser.
 const currentTasks=reading.tasks.map(({title,finish,percentComplete})=>({title,finish,percentComplete}));
 const completedItems:PlannerProgressReview['completedItems']=[],overdueItems:PlannerProgressReview['overdueItems']=[];
 let undated=0,otherOpen=0;
 for(const {title,finish,percentComplete} of currentTasks){
  if(percentComplete===100)completedItems.push({title,finish});
  else if(!finish)undated++;
  else if(finish<today)overdueItems.push({title,finish});
  else otherOpen++;
 }
 return {observedAt,coverage:{observed:total,expected:total,complete:true},currentTasks,completedItems,overdueItems,
  counts:{completed:completedItems.length,overdue:overdueItems.length,undated,otherOpen}};
}
