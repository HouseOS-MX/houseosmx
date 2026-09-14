import {randomUUID} from "node:crypto";
import {apapachoHostelworldSource} from "@/config/reputation/apapacho";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

export const HOSTELWORLD_PROVENANCE="MANUAL_HOSTELWORLD_SNAPSHOT" as const;
export const hostelworldReputationScope=(propertyId:string)=>`hostelworld-reputation:${propertyId}`;
export type HostelworldFreshness="CURRENT"|"AGING"|"STALE"|"UNAVAILABLE";
export type HostelworldSnapshot={id:string;propertyId:string;propertyName:string;hostelworldPropertyId:string;rating:number;scale:10;reviewCount:number;observedDate:string;sourceUrl:string;capturedAt:string;actorId:string;actorName:string;provenance:typeof HOSTELWORLD_PROVENANCE;provenanceNote?:string};
export type HostelworldSnapshotState={schemaVersion:1;propertyId:string;hostelworldPropertyId:string;snapshots:HostelworldSnapshot[]};
export type CreateHostelworldSnapshotInput={propertyId:unknown;rating:unknown;reviewCount:unknown;observedDate:unknown;sourceUrl:unknown;provenanceNote?:unknown};

const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const dateParts=(value:string)=>{if(!datePattern.test(value))return null;const [year,month,day]=value.split("-").map(Number),date=new Date(Date.UTC(year,month-1,day));return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?{year,month,day}:null};
export const mexicoCityDate=(instant=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(instant);
const canonicalUrl=(value:string)=>{const url=new URL(value.trim());if(!/(^|\.)hostelworld\.com$/i.test(url.hostname)||!url.pathname.includes(`/p/${apapachoHostelworldSource.hostelworldPropertyId}/`))throw new Error("Source URL must be the supported Apapacho Hostelworld listing.");url.hash="";url.search="";return url.toString()};

export function normalizeHostelworldState(value:unknown):HostelworldSnapshotState{
  const row=value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<HostelworldSnapshotState>:{};
  const snapshots=Array.isArray(row.snapshots)?row.snapshots.filter((item):item is HostelworldSnapshot=>Boolean(item&&typeof item==="object"&&!Array.isArray(item)&&typeof (item as HostelworldSnapshot).id==="string"&&dateParts((item as HostelworldSnapshot).observedDate))):[];
  return{schemaVersion:1,propertyId:apapachoHostelworldSource.propertyId,hostelworldPropertyId:apapachoHostelworldSource.hostelworldPropertyId,snapshots:[...snapshots].sort((a,b)=>a.observedDate.localeCompare(b.observedDate)||a.capturedAt.localeCompare(b.capturedAt)||a.id.localeCompare(b.id))};
}
export function validateHostelworldSnapshot(input:CreateHostelworldSnapshotInput){
  const propertyId=String(input.propertyId??"").trim();if(propertyId!==apapachoHostelworldSource.propertyId)throw new Error("This snapshot workflow supports Apapacho only.");
  const rating=typeof input.rating==="number"?input.rating:Number(String(input.rating??"").trim());if(!Number.isFinite(rating)||rating<0||rating>10)throw new Error("Rating must be between 0 and 10.");
  const reviewCount=typeof input.reviewCount==="number"?input.reviewCount:Number(String(input.reviewCount??"").trim());if(!Number.isInteger(reviewCount)||reviewCount<0)throw new Error("Review count must be a non-negative whole number.");
  const observedDate=String(input.observedDate??"").trim();if(!dateParts(observedDate))throw new Error("Observation date must be a valid date.");if(observedDate>mexicoCityDate())throw new Error("Observation date cannot be in the future.");
  let sourceUrl:string;try{sourceUrl=canonicalUrl(String(input.sourceUrl??""))}catch(error){throw new Error(error instanceof Error?error.message:"Source URL must be valid.")}
  const provenanceNote=typeof input.provenanceNote==="string"&&input.provenanceNote.trim()?input.provenanceNote.trim().slice(0,500):undefined;
  return{propertyId,rating,reviewCount,observedDate,sourceUrl,provenanceNote};
}
const duplicateKey=(row:Pick<HostelworldSnapshot,"propertyId"|"rating"|"reviewCount"|"observedDate">)=>[row.propertyId,row.observedDate,row.rating.toFixed(2),row.reviewCount].join("|");
export function hostelworldFreshness(snapshot:HostelworldSnapshot|null,now=new Date()):HostelworldFreshness{
  if(!snapshot)return"UNAVAILABLE";const current=dateParts(mexicoCityDate(now)),observed=dateParts(snapshot.observedDate);if(!current||!observed)return"UNAVAILABLE";
  const days=Math.floor((Date.UTC(current.year,current.month-1,current.day)-Date.UTC(observed.year,observed.month-1,observed.day))/86400000);if(days<=7)return"CURRENT";if(days<=14)return"AGING";return"STALE";
}
export async function readHostelworldReputation(propertyId=apapachoHostelworldSource.propertyId){const document=await getSharedDocument(hostelworldReputationScope(propertyId)),state=normalizeHostelworldState(document?.state),latest=state.snapshots.at(-1)??null,previous=state.snapshots.at(-2)??null;return{revision:document?.revision??0,updatedAt:document?.updatedAt??null,state,latest,previous,freshness:hostelworldFreshness(latest)}}
export async function appendHostelworldSnapshot(input:CreateHostelworldSnapshotInput,actor:{id:string;name:string}){
  const valid=validateHostelworldSnapshot(input);
  for(let attempt=0;attempt<4;attempt++){
    const current=await readHostelworldReputation(valid.propertyId);if(current.state.snapshots.some(row=>duplicateKey(row)===duplicateKey(valid)))return{ok:false as const,code:"DUPLICATE" as const,message:"That exact Hostelworld observation is already retained.",current};
    const snapshot:HostelworldSnapshot={id:`HW-${randomUUID()}`,propertyId:valid.propertyId,propertyName:apapachoHostelworldSource.propertyName,hostelworldPropertyId:apapachoHostelworldSource.hostelworldPropertyId,rating:valid.rating,scale:10,reviewCount:valid.reviewCount,observedDate:valid.observedDate,sourceUrl:valid.sourceUrl,capturedAt:new Date().toISOString(),actorId:actor.id,actorName:actor.name,provenance:HOSTELWORLD_PROVENANCE,...(valid.provenanceNote?{provenanceNote:valid.provenanceNote}:{})};
    const next:HostelworldSnapshotState={...current.state,snapshots:[...current.state.snapshots,snapshot].sort((a,b)=>a.observedDate.localeCompare(b.observedDate)||a.capturedAt.localeCompare(b.capturedAt)||a.id.localeCompare(b.id))};
    const saved=await saveSharedDocument(hostelworldReputationScope(valid.propertyId),next,current.revision,actor.name);if(saved.ok)return{ok:true as const,snapshot,record:await readHostelworldReputation(valid.propertyId)};
  }
  throw new Error("Hostelworld snapshot history changed on another device. Refresh and try again.");
}
