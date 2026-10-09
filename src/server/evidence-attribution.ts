import {getSharedDocumentRaw,saveSharedDocument} from './house-store';
import {currentHumanAttribution} from './human-attribution-context';
import type {HumanActorAttribution} from '@/domain/human-attribution';

export const evidenceAttributionScope=(path:string)=>`evidence-access:${path}`;
/** Add the uploader to the existing private evidence manifest. An ACTOR_ONLY
 * manifest grants no read authority; the existing authorization step still must
 * retain its canonical HOUSEKEEPING grant or closing record. */
export async function retainEvidenceUploader(path:string){
 const actor=await currentHumanAttribution();if(!actor)return;
 const result=await saveSharedDocument(evidenceAttributionScope(path),{kind:'ACTOR_ONLY',uploadedByUserId:actor.actorUserId,humanAttribution:{uploadedBy:actor}},0,'SYSTEM · evidence uploader');
 if(!result.ok)throw new Error('Evidence uploader provenance could not be retained. Upload acceptance is incomplete.');
}
export async function hydrateEvidenceUploaders(scope:string,state:unknown){
 if(!scope.startsWith('housekeeping-')&&!scope.startsWith('frontdesk-closing-'))return state;
 const reads=new Map<string,Promise<Awaited<ReturnType<typeof getSharedDocumentRaw>>>>();
 async function visit(value:unknown):Promise<unknown>{
  if(Array.isArray(value))return Promise.all(value.map(visit));
  if(!value||typeof value!=='object')return value;
  const row=value as Record<string,unknown>,out={...row};
  for(const [key,child] of Object.entries(row))if(key!=='humanAttribution')out[key]=await visit(child);
  delete out.uploadedByUserId; // every parallel uploader ID must come from its private manifest
  if(typeof row.path!=='string'||typeof row.uploadedBy!=='string'||typeof row.name!=='string'||!/^\d{4}-\d{2}-\d{2}\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(row.path))return out;
  let pending=reads.get(row.path);if(!pending){pending=getSharedDocumentRaw(evidenceAttributionScope(row.path));reads.set(row.path,pending);}
  const manifest=(await pending)?.state as {uploadedByUserId?:string;humanAttribution?:{uploadedBy?:HumanActorAttribution}}|undefined;
  const actor=manifest?.humanAttribution?.uploadedBy;
  if(actor&&actor.actorUserId!==manifest?.uploadedByUserId)throw new Error('Evidence uploader identity conflicts with its canonical manifest. Nothing was saved.');
  if(actor){out.humanAttribution={...(row.humanAttribution as object||{}),uploadedBy:actor};out.uploadedBy=actor.actorName;}
  // Existing manifests already captured this Auth ID. Copy it; do not resolve the name.
  if(manifest?.uploadedByUserId)out.uploadedByUserId=manifest.uploadedByUserId;
  else delete out.uploadedByUserId; // a legacy label cannot establish an uploader ID
  return out;
 }
 return visit(state);
}
