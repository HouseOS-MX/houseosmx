import type {CalendarEvent, EventDepartmentWork, EventPlan} from './tools';

export const chargeTask='Charge all card terminals early at Front Desk, the entrance and both bars, including Mercado Pago backups.';
export const testTask='Test payment terminals, connectivity and backup at Front Desk, the entrance and both bars. For large parties verify at least two working Mercado Pago terminals.';
export function isParty(title:string){
 return /\b(?:part(?:y|ies)|fiestas?|mother[\s-]*func?kers?)\b/i.test(title);
}

type Party=Pick<CalendarEvent,'id'|'date'|'start'|'title'>;
function covers(row:EventDepartmentWork,charge:boolean){
 if(row.executionRequired===false||row.stage==='live'||row.stage==='after'||row.phase==='AFTER'||row.phase==='DURING')return false;
 const text=row.task;
 return /\b(?:terminals?|terminales|card readers?|mercado\s*pago)\b/i.test(text) &&
  (charge?/\b(?:charge|charging|recharge|plug in|carga|cargar|cargando)\b/i:/\b(?:test|connectivity|connection|conexi[oó]n|probar|conectividad)\b/i).test(text);
}

// Add ordinary occurrence actions so that the briefing, blockers, live board and
// handover share one status. All timestamps are Mexico City wall-clock values.
export function partyTerminals(event:Party,plan:EventPlan,prior?:EventPlan,force=false):EventPlan{
 if((!force&&!isParty(event.title))||plan.eventId!==event.id||plan.status==='ARCHIVED'||plan.closeoutCompletedAt)return plan;
 const start=Date.parse(event.date+'T'+event.start+':00Z');
 if(!Number.isFinite(start))return plan;
 const before=(minutes:number)=>new Date(start-minutes*60_000).toISOString().slice(0,16);
 const rows=plan.departmentWork||[];
 const added:EventDepartmentWork[]=[];
 for(const charge of [true,false]){
  const id=(charge?'terminal-charge-':'terminal-test-')+event.id;
  if(rows.some(row=>row.id===id||covers(row,charge)))continue;
  const previous=prior?.departmentWork?.find(row=>row.id===id);
  const scheduledAt=charge?(before(120)<event.date+'T11:00'?before(120):event.date+'T11:00'):before(50);
  added.push(previous?{...previous,...(previous.status==='OPEN'?{scheduledAt}:{})}:{
   id,department:'Bar',owner:'Bar',supportingDepartments:['Front Desk','Activities'],
   task:charge?chargeTask:testTask,status:'OPEN',phase:'BEFORE',stage:charge?'prep':'flight',scheduledAt
  });
 }
 return added.length?{...plan,departmentWork:[...rows,...added]}:plan;
}
