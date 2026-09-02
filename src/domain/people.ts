import type {RosterPerson,ToolsState} from "@/domain/tools";

type PersonWithOptionalCode=Omit<RosterPerson,"userCode">&{userCode?:string};

const validCode=(value:unknown):value is string=>typeof value==="string"&&/^\d{2}$/.test(value)&&value!=="00";
export const formatPersonCode=(value:number)=>String(value).padStart(2,"0");

export function repairPeopleCodes(people:PersonWithOptionalCode[]){
  const used=new Set<string>();
  let contaminated=false;
  for(const person of people){
    if(!validCode(person.userCode)||used.has(person.userCode)){contaminated=true;break}
    used.add(person.userCode);
  }
  if(contaminated){
    if(people.length>99)throw new Error("House OS supports up to 99 two-digit People codes.");
    const repaired=people.map((person,index)=>({...person,userCode:formatPersonCode(index+1)} as RosterPerson));
    return{people:repaired,nextCode:people.length+1,repaired:true};
  }
  const max=people.reduce((highest,person)=>Math.max(highest,Number(person.userCode||0)),0);
  return{people:people as RosterPerson[],nextCode:max+1,repaired:false};
}

export function personHasOperationalHistory(state:ToolsState,personId:string){
  const person=state.people.find(row=>row.id===personId);
  if(!person)return false;
  const name=person.name.trim();
  return state.scheduleAssignments.some(row=>row.personId===personId||(!row.personId&&row.person===name))
    ||state.trainingProgress.some(row=>row.personId===personId||row.verifiedBy===name)
    ||state.maintenanceTickets.some(row=>row.assignedPersonId===personId||row.assignedPersonName===name||row.owner===name)
    ||state.calendarEvents.some(row=>row.owner===name)
    ||state.marketingItems.some(row=>row.owner===name)
    ||state.exportHistory.some(row=>row.generatedBy===name);
}

export function personRemovalMode(state:ToolsState,personId:string):"DELETE"|"DEACTIVATE"{
  return personHasOperationalHistory(state,personId)?"DEACTIVATE":"DELETE";
}
