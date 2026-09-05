import type {Requirement} from "@/domain/requirement";
import type {RosterPerson,ScheduleAssignment} from "@/domain/tools";

export type RequirementCoverageState="AVAILABLE"|"UNASSIGNED"|"ASSIGNED_OWNER_UNAVAILABLE"|"NO_OWNER_AVAILABLE"|"COVERAGE_UNCONFIRMED";
export type RequirementCoverage={state:RequirementCoverageState;reason:string;onShiftPersonIds:string[];assignedPersonId:string|null;confirmed:boolean};
export type RequirementCoverageIntervention={level:"NONE"|"MANAGER"|"GM";required:boolean;reason:string};

const norm=(value:string)=>value.trim().toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const timeMinute=(value:string)=>{if(value==="24:00")return 1440;const match=value.match(/^(\d{1,2}):(\d{2})$/);if(!match)return null;const hour=Number(match[1]),minute=Number(match[2]);return hour>=0&&hour<=23&&minute>=0&&minute<=59?hour*60+minute:null;};
const mexicoParts=(at:Date)=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(at);const get=(type:string)=>parts.find(part=>part.type===type)?.value||"";return{date:`${get("year")}-${get("month")}-${get("day")}`,minute:Number(get("hour"))*60+Number(get("minute"))};};
const covers=(assignment:ScheduleAssignment,minute:number)=>{const start=timeMinute(assignment.start),end=timeMinute(assignment.end);if(start===null||end===null)return null;if(end>=start)return minute>=start&&minute<end;return minute>=start||minute<end;};

export function requirementCoverage(requirement:Requirement,assignments:ScheduleAssignment[],people:RosterPerson[],at=new Date(),operatingDate?:string|null):RequirementCoverage{
 const clock=mexicoParts(at),coverageDate=operatingDate||clock.date,functionKey=norm(requirement.ownerFunction),published=assignments.filter(row=>row.status==="PUBLISHED"&&row.date===coverageDate&&norm(row.function)===functionKey&&row.personId),activePeople=new Set(people.filter(person=>person.active).map(person=>person.id));
 if(!published.length)return{state:"COVERAGE_UNCONFIRMED",reason:`No published ${requirement.ownerFunction} coverage exists for operating day ${coverageDate}.`,onShiftPersonIds:[],assignedPersonId:requirement.assignedPersonId||null,confirmed:false};
 const evaluable=published.map(row=>({row,covers:covers(row,clock.minute)})).filter(item=>item.covers!==null);
 if(!evaluable.length)return{state:"COVERAGE_UNCONFIRMED",reason:`Published ${requirement.ownerFunction} coverage has no evaluable shift times.`,onShiftPersonIds:[],assignedPersonId:requirement.assignedPersonId||null,confirmed:false};
 const onShift=[...new Set(evaluable.filter(item=>item.covers).map(item=>item.row.personId!).filter(id=>activePeople.has(id)))];
 if(requirement.assignedPersonId){
  if(onShift.includes(requirement.assignedPersonId))return{state:"AVAILABLE",reason:"Assigned owner is on the published shift.",onShiftPersonIds:onShift,assignedPersonId:requirement.assignedPersonId,confirmed:true};
  return{state:onShift.length?"ASSIGNED_OWNER_UNAVAILABLE":"NO_OWNER_AVAILABLE",reason:onShift.length?"Assigned owner is not on shift; another published owner is available.":`No active published ${requirement.ownerFunction} owner is on shift.`,onShiftPersonIds:onShift,assignedPersonId:requirement.assignedPersonId,confirmed:true};
 }
 return{state:onShift.length?"UNASSIGNED":"NO_OWNER_AVAILABLE",reason:onShift.length?`Requirement has no named owner; ${onShift.length} published on-shift candidate${onShift.length===1?" exists":"s exist"}.`:`No active published ${requirement.ownerFunction} owner is on shift.`,onShiftPersonIds:onShift,assignedPersonId:null,confirmed:true};
}

export function requirementCoverageIntervention(requirement:Requirement,coverage:RequirementCoverage):RequirementCoverageIntervention{
 if(!coverage.confirmed)return{level:"NONE",required:false,reason:coverage.reason};
 if(coverage.state==="AVAILABLE")return{level:"NONE",required:false,reason:"Assigned owner is available."};
 if(requirement.priority==="CRITICAL"||requirement.priority==="HIGH")return{level:"GM",required:true,reason:`${coverage.state.replaceAll("_"," ")} · urgent outcome requires a viable on-shift owner or alternative operating plan.`};
 return{level:"MANAGER",required:true,reason:`${coverage.state.replaceAll("_"," ")} · assign, reassign, or explicitly defer if the outcome can safely wait.`};
}
