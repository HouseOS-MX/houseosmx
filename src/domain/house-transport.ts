/** History remains canonical server-side; an operational snapshot is never its authority. */
export function operationalHouseState(value:unknown):unknown{
 if(!value||typeof value!=="object"||Array.isArray(value))return value;
 const {developmentTaskArchive:_,cleaningObstructions:__,...state}=value as Record<string,unknown>;
 return state;
}

/** SQLite parity with the locked managed-store contract. Do not merge client history. */
export function preserveDevelopmentArchive(before:unknown,submitted:unknown,mode:string,at=new Date()):unknown{
 const current=(before||{}) as Record<string,unknown>;
 const next=operationalHouseState(submitted) as Record<string,unknown>;
 if(!next||typeof next!=="object"||Array.isArray(next))throw new Error("House state must be an object.");
 const archive=Array.isArray(current.developmentTaskArchive)?current.developmentTaskArchive:[];
 if(typeof current.operatingDate==='string'&&typeof next.operatingDate==='string'&&next.operatingDate<current.operatingDate)throw new Error('House operating date cannot move backwards');
 const tasks=Array.isArray(current.tasks)?current.tasks:[];
 const advancing=typeof current.operatingDate==="string"&&typeof next.operatingDate==="string"&&next.operatingDate>current.operatingDate;
 if(advancing&&mode==="DEVELOPMENT"&&tasks.length){
  if(!Array.isArray(next.tasks)||next.tasks.length)throw new Error("DEVELOPMENT rollover must archive the canonical tasks before clearing the active day.");
  return {...next,developmentTaskArchive:[{operatingDate:current.operatingDate,archivedAt:at.toISOString(),tasks},...archive]};
 }
 return {...next,developmentTaskArchive:archive};
}
