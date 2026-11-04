import {createHash} from 'node:crypto';
import {getSharedDocument,saveSharedDocument} from './house-store';
import type {DobSlice} from './cloudbeds-dob-snapshot';

type History=NonNullable<DobSlice['inactiveEvidence']>;
const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const scope=`canonical:${property}:guest-dob-inactive-history-v1`;
function entries(state:unknown):History{
 if(state==null)return{};
 const row=state as {schemaVersion?:number;records?:History};
 if(row.schemaVersion!==1||!row.records||typeof row.records!=='object'||Array.isArray(row.records))throw new Error('DOB retained history is unavailable.');
 return row.records;
}

/** Server-only historical evidence; never a source of active membership/alerts.
 * The released v1 snapshot writer has no reference to this independent scope. */
export async function readCloudbedsDobInactiveHistory():Promise<History>{
 return entries((await getSharedDocument(scope))?.state);
}

export async function preserveCloudbedsDobInactiveHistory(incoming:History|undefined):Promise<void>{
 if(!incoming||!Object.keys(incoming).length)return;
 for(let attempt=0;attempt<4;attempt++){
  const document=await getSharedDocument(scope),prior=entries(document?.state),records={...prior};let changed=false;
  for(const [key,value] of Object.entries(incoming)){
   const encoded=JSON.stringify(value);
   // Retain distinct observations of the same stay, with their original clocks.
   // Retries and concurrent writers add no duplicate or replacement records.
   const target=prior[key]&&JSON.stringify(prior[key])!==encoded?`${key}:${createHash('sha256').update(encoded).digest('hex')}`:key;
   if(!records[target]){records[target]=value;changed=true;}
  }
  if(!changed)return;
  const saved=await saveSharedDocument(scope,{schemaVersion:1,records},document?.revision??0,'SYSTEM · Cloudbeds inactive DOB history');
  if(saved.ok)return;
 }
 throw new Error('DOB retained history changed during synchronization.');
}
