import type {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fixtureDatabase,reset as resetBase,document,requirement,OWNER,PROPERTY,id} from './commissioning-reset-fixture';
export {OWNER,PROPERTY,id,document,requirement};
// Disposable fixture cleanup clears controls before guarded source documents.
export async function reset(db:PGlite){await db.exec("delete from houseos_shared_documents where scope='requirement-lifecycle-v1'");await resetBase(db);}
export async function capacityDatabase(){const db=await fixtureDatabase();await db.exec(readFileSync('database/proposals/commissioning_capacity_history.sql','utf8'));return db;}
export async function seedCapacity(db:PGlite,n=1,extra:Record<string,unknown>={},rowExtra:Record<string,unknown>={}){
 const date='2026-10-01',signalId='capacity:'+date+':synthetic-'+n,sourceRef=signalId+':cycle:1';
 const record={id:signalId+':control:1',signalId,cycle:1,requirementSourceRef:sourceRef,status:'OPEN',createdAt:date+'T13:00:00Z',updatedAt:date+'T14:00:00Z',latestSignal:{date},firstSignal:{date},requiredResolutionUnits:1,reservationUniverse:[{reservationID:'synthetic-only',guestName:'Synthetic guest',maxResolvableUnits:1}],sourceActive:false,sourceClearedAt:date+'T14:00:00Z',resolutionItems:[],...extra};
 const stored=(await db.query<{state_json:{version:1;records:unknown[]}}>("select state_json from houseos_shared_documents where scope='capacity-control-ledger-v1'")).rows[0]?.state_json;
 await document(db,'capacity-control-ledger-v1',{version:1,records:[...(stored?.records||[]),record]});
 const row=await requirement(db,n,{source_ref:sourceRef,subject_type:'HOUSE',subject_id:'capacity:'+date,room_id:null,owner_function:'Front Desk',priority:'HIGH',policy_json:{source:'PUBLISHED_STANDARD',standardId:'std-capacity-exception',standardVersion:1},...rowExtra},false);
 await db.query("insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,requirement_id,actor,payload_json) values($1,now(),$2,'REQUIREMENT_CREATED','CLOUDBEDS','HOUSE','capacity',$3,'SYSTEM · Capacity control','{}')",[randomUUID(),PROPERTY,row.id]);
 return {record,row};
}
export async function previewCapacity(db:PGlite,actor=OWNER,receipt?:string){return(await db.query<any>('select houseos_preview_commissioning_capacity($1,$2,$3) result',[actor,PROPERTY,receipt||null])).rows[0].result;}
export async function retireCapacity(db:PGlite,token:string,request=randomUUID(),reason='Synthetic commissioning capacity retirement',actor=OWNER){return(await db.query<any>('select houseos_retire_commissioning_capacity($1,$2,$3,$4,$5) result',[actor,PROPERTY,request,token,reason])).rows[0].result;}
