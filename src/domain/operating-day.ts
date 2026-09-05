import type {OperatingMode} from "@/domain/operating-mode";
import type {AuditRecord,RuntimeState,TaskInstance} from "@/domain/types";

export const HOUSE_TIME_ZONE="America/Mexico_City";
export const HOUSE_DAY_START_HOUR=7;

const partsFor=(at:Date)=>Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:HOUSE_TIME_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(at).filter(part=>part.type!=="literal").map(part=>[part.type,part.value]));
const dateString=(year:number,month:number,day:number)=>new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10);

export function operatingDateFor(at=new Date()){
  const parts=partsFor(at);const year=Number(parts.year),month=Number(parts.month),day=Number(parts.day),hour=Number(parts.hour);
  if(hour>=HOUSE_DAY_START_HOUR)return dateString(year,month,day);
  const previous=new Date(Date.UTC(year,month-1,day)-86_400_000);
  return previous.toISOString().slice(0,10);
}

const mexicoClock=(at:Date)=>new Intl.DateTimeFormat("en-GB",{timeZone:HOUSE_TIME_ZONE,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(at);
const overdue=(task:TaskInstance,previousDate:string,targetDate:string)=>{
  if(!task.scheduledDate||task.scheduledDate>=targetDate||task.dueAt.startsWith("Overdue ·"))return task;
  return {...task,dueAt:`Overdue · ${task.scheduledDate||previousDate} · ${task.dueAt}`};
};

/**
 * The 07:00 boundary advances the operating-day projection. In LIVE/PILOT it
 * preserves unresolved obligations. In DEVELOPMENT it archives test tasks and
 * clears them from the active day so test debt cannot masquerade as live debt.
 * It never manufactures a new daily plan, checklist cadence, assignment or
 * deadline from source code.
 */
export function rolloverRuntimeState(current:RuntimeState,targetDate:string,at=new Date(),mode:OperatingMode="LIVE"):RuntimeState{
  if(current.operatingDate===targetDate)return current;
  const previousDate=current.operatingDate;
  const sourceTasks=current.tasks??[];
  const development=mode==="DEVELOPMENT";
  const tasks=development?[]:sourceTasks.filter(task=>task.status!=="VERIFIED").map(task=>overdue(task,previousDate,targetDate));
  const developmentTaskArchive=development&&sourceTasks.length
    ?[{operatingDate:previousDate,archivedAt:at.toISOString(),tasks:sourceTasks},...(current.developmentTaskArchive??[])]
    :current.developmentTaskArchive;
  const recordText=development
    ?`Operating day ${previousDate} → ${targetDate} · 07:00 Mexico City boundary · DEVELOPMENT · ${sourceTasks.length} test task${sourceTasks.length===1?"":"s"} archived from active day`
    :`Operating day ${previousDate} → ${targetDate} · 07:00 Mexico City boundary · ${mode} · ${tasks.length} unresolved task${tasks.length===1?"":"s"} carried forward`;
  const record:AuditRecord={id:`AU-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,time:mexicoClock(at),type:"DAY_ROLLOVER",actor:"HOUSE OS",record:recordText,occurredAt:at.toISOString(),source:"HOUSE_OS",before:{operatingDate:previousDate,mode},after:{operatingDate:targetDate,mode,archivedTestTasks:development?sourceTasks.length:0}};
  return {...current,operatingDate:targetDate,tasks,developmentTaskArchive,eventItems:[],eventPreflight:{},eventControls:{},standardAudits:[],auditTrail:[record,...(current.auditTrail??[])].slice(0,250)};
}
