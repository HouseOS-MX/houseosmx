import {getSharedDocumentMetadata,readSharedDocumentFields,storageMode,type SharedDocument} from './house-store';
import type {ToolsState} from '@/domain/tools';

const fields=['people','standingResponsibilityLinks','scheduleAssignments','scheduleTemplateWeeks','scheduleResponsibilityDefinitions','schedulePublications','staffPhotoJobs'] as const;
type Version=NonNullable<Awaited<ReturnType<typeof getSharedDocumentMetadata>>>;
type Snapshot={key:string;serialized:string;expiresAt:number};
let source='',generation=0,observed:Version|null=null,retained:Snapshot|null=null;
const pending=new Map<string,Promise<string>>();
const MAX_BYTES=8*1024*1024,RETENTION_MS=60_000;
const identity=()=>JSON.stringify([process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'',process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192']);
const valid=(v:Version)=>v.scope==='tools'&&Number.isSafeInteger(v.revision)&&v.revision>=0&&typeof v.updatedAt==='string'&&Number.isFinite(Date.parse(v.updatedAt))&&typeof v.updatedBy==='string';
const same=(a:Version,b:Version)=>a.revision===b.revision&&a.updatedAt===b.updatedAt&&a.updatedBy===b.updatedBy;
const key=(v:Version)=>JSON.stringify([source,v.revision,v.updatedAt,v.updatedBy]);

/** Private response source only, never a write/upload before-image or permission cache.
 * Every consumer (including the post-Storage recheck) reads fresh canonical metadata.
 * Version identity proves reuse; the retention limit only bounds server memory.
 * Each caller must independently authenticate and apply the existing surface policy.
 */
export async function readStaffPhotoRoster(){
 if(storageMode()!=='supabase')return readDirect();
 const next=identity();
 if(next!==source){source=next;generation++;observed=null;retained=null;pending.clear();}
 const ownGeneration=generation;
 const unchanged=()=>{if(ownGeneration!==generation||next!==identity()||storageMode()!=='supabase')throw Error('Staff photo source changed while reading.');};
 const metadata=await getSharedDocumentMetadata('tools');
 unchanged();
 if(!metadata||!valid(metadata)){retained=null;throw Error('Canonical photo roster metadata is unavailable.');}
 if(observed&&(metadata.revision<observed.revision||metadata.revision===observed.revision&&!same(metadata,observed)))throw Error('Photo roster metadata changed its version identity.');
 observed={...metadata};
 if(retained&&retained.expiresAt<=Date.now())retained=null;
 const versionKey=key(metadata);
 if(retained?.key===versionKey)return detach(retained.serialized);
 let request=pending.get(versionKey);
 if(!request){
  if(pending.size>=8)throw Error('Staff photo source is busy.');
  request=(async()=>{
   const doc=await readDirect();
   unchanged();
   if(!valid(doc)||doc.revision<metadata.revision||doc.revision===metadata.revision&&!same(doc,metadata))throw Error('Photo roster is older than its canonical metadata.');
   if(observed&&(doc.revision<observed.revision||doc.revision===observed.revision&&!same(doc,observed)))throw Error('Photo roster changed during the read.');
   observed={scope:doc.scope,revision:doc.revision,updatedAt:doc.updatedAt,updatedBy:doc.updatedBy};
   const serialized=JSON.stringify(doc);
   if(Buffer.byteLength(serialized)<=MAX_BYTES)retained={key:key(doc),serialized,expiresAt:Date.now()+RETENTION_MS};
   return serialized;
  })();
  pending.set(versionKey,request);
  const own=request,remove=()=>{if(pending.get(versionKey)===own)pending.delete(versionKey);};
  void own.then(remove,remove);
 }
 const serialized=await request;
 unchanged();
 const doc=detach(serialized);
 if(observed&&(doc.revision<observed.revision||doc.revision===observed.revision&&!same(doc,observed)))throw Error('Photo roster changed while waiting.');
 return doc;
}
const detach=(serialized:string)=>JSON.parse(serialized) as SharedDocument&{state:ToolsState};
async function readDirect(){
 const doc=await readSharedDocumentFields('tools',fields);
 if(!doc||!doc.state||typeof doc.state!=='object'||Array.isArray(doc.state))throw Error('Canonical photo roster is unavailable.');
 return {...doc,state:doc.state as ToolsState};
}
