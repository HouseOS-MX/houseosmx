/** Only schedule-backed owner labels. Operations is not an alias for the Event Lead. */
export const eventRoleLabels=['Event Lead','Front Desk','Bar','Cleaning','Maintenance','Management','Night'] as const;
export type EventRole=typeof eventRoleLabels[number];
export type EventRoleMatch={
 role:EventRole;
 state:'assigned'|'unfilled'|'ambiguous'|'unavailable';
 name?:string;
 candidates?:string[];
};
export type EventRoleSchedule={matches:(EventRoleMatch&{actionId?:string})[]};

export function eventOwnerRole(owner?:string):EventRole|undefined{
 const key=owner?.trim().toLowerCase().replace(/\s+/g,' ');
 if(key==='activities'||key==='event leads'||key==='activity lead'||key==='activities lead')return 'Event Lead';
 if(key==='frontdesk'||key==='reception')return 'Front Desk';
 if(key==='housekeeping')return 'Cleaning';
 return eventRoleLabels.find(role=>role.toLowerCase()===key);
}

/** Display only. Never copy a resolved name into an assignment, audit entry or permission check. */
export function eventRoleMatch(schedule:EventRoleSchedule|undefined,owner:string|undefined,actionId?:string):EventRoleMatch|undefined{
 const role=eventOwnerRole(owner);
 if(!role)return undefined;
 const id=role==='Event Lead'?undefined:actionId;
 return schedule?.matches.find(row=>row.role===role&&row.actionId===id)??{role,state:'unavailable'};
}

export function resolveEventRole(schedule:EventRoleSchedule|undefined,owner:string|undefined,actionId?:string){
 const match=eventRoleMatch(schedule,owner,actionId);
 if(!match)return owner?.trim()||'Unassigned';
 if(match.name)return match.name+' · '+match.role;
 if(match.state==='ambiguous')return match.role+' · confirm owner ('+match.candidates?.join(', ')+')';
 return match.role+(match.state==='unfilled'?' · check schedule':' · schedule unavailable');
}
