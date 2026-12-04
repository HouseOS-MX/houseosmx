import type {HumanAttributed} from '@/domain/human-attribution';
import {createHash,randomUUID} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const SCOPE=`staff-files:${PROPERTY_ID}`;

export type StaffRecordType="EMPLOYMENT_START"|"EMPLOYMENT_END"|"WARNING"|"FINAL_WARNING"|"RAISE"|"RAISE_REQUEST"|"REVIEW"|"PERFORMANCE_PLAN"|"PROMOTION"|"ROLE_CHANGE"|"COMMENDATION"|"MANAGER_NOTE";
export type StaffRecordStatus="ACTIVE"|"RESOLVED"|"APPROVED"|"DECLINED"|"VOIDED";
export type StaffRecordBasis="FACT"|"MANAGER_ASSESSMENT";
export type StaffRecord=HumanAttributed&{
 id:string;
 personId:string;
 type:StaffRecordType;
 effectiveDate:string;
 title:string;
 detail:string;
 status:StaffRecordStatus;
 basis:StaffRecordBasis;
 amount?:number;
 currency?:"MXN";
 createdAt:string;
 createdBy:string;
 updatedAt?:string;
 updatedBy?:string;
};
type StaffFileStore={schemaVersion:1;records:StaffRecord[]};
const empty=():StaffFileStore=>({schemaVersion:1,records:[]});

async function readStore(){const doc=await getSharedDocument(SCOPE);const value=doc?.state;if(value&&typeof value==="object"&&!Array.isArray(value)&&Array.isArray((value as Partial<StaffFileStore>).records))return{store:value as StaffFileStore,revision:doc?.revision||0};return{store:empty(),revision:doc?.revision||0};}
export async function listStaffRecords(personId?:string){const {store,revision}=await readStore();const rows=personId?store.records.filter(row=>row.personId===personId):store.records;return{ok:true as const,records:rows.sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.createdAt.localeCompare(a.createdAt)),revision};}

export async function addStaffRecord(input:{personId:string;type:StaffRecordType;effectiveDate:string;title:string;detail:string;status?:StaffRecordStatus;basis?:StaffRecordBasis;amount?:number},actor:string,operation?:{actorId:string;requestId:string}){
 const personId=input.personId.trim(),title=input.title.trim(),detail=input.detail.trim();if(!personId||!title||!detail||!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate))throw new Error("Person, date, title and detail are required.");
 const amount=typeof input.amount==="number"&&Number.isFinite(input.amount)&&input.amount>=0?input.amount:undefined;
 if(operation && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(operation.requestId))throw Error("Invalid staff record request ID.");
 const id=operation?"HR-"+createHash("sha256").update(JSON.stringify([operation.actorId,operation.requestId])).digest("hex"):"HR-"+randomUUID();
 for(let attempt=0;attempt<3;attempt++){
  const {store,revision}=await readStore();const prior=store.records.find(row=>row.id===id);
  if(prior){
   if(prior.personId!==personId||prior.title!==title||prior.detail!==detail||prior.type!==input.type||prior.effectiveDate!==input.effectiveDate||prior.basis!==(input.basis||"FACT")||prior.amount!==amount)throw Error("This staff record request already saved different information.");
   return {ok:true as const,record:prior};
  }
  const record:StaffRecord={id,personId,type:input.type,effectiveDate:input.effectiveDate,title,detail,status:input.status||"ACTIVE",basis:input.basis||"FACT",amount,currency:amount===undefined?undefined:"MXN",createdAt:new Date().toISOString(),createdBy:actor};
  const next:StaffFileStore={schemaVersion:1,records:[record,...store.records].slice(0,5000)};const saved=await saveSharedDocument(SCOPE,next,revision,actor);if(saved.ok)return{ok:true as const,record:(saved.document.state as StaffFileStore).records.find(row=>row.id===record.id)!};
 }
 throw new Error("Staff file changed during save. Please retry.");
}

export async function updateStaffRecordStatus(id:string,status:StaffRecordStatus,actor:string){
 for(let attempt=0;attempt<2;attempt++){
  const {store,revision}=await readStore();const current=store.records.find(row=>row.id===id);if(!current)throw new Error("Staff record not found.");if(current.status===status)return {ok:true as const,record:current};const now=new Date().toISOString();const next:StaffFileStore={schemaVersion:1,records:store.records.map(row=>row.id===id?{...row,status,updatedAt:now,updatedBy:actor}:row)};const saved=await saveSharedDocument(SCOPE,next,revision,actor);if(saved.ok)return{ok:true as const,record:(saved.document.state as StaffFileStore).records.find(row=>row.id===id)!};
 }
 throw new Error("Staff file changed while updating. Please retry.");
}
