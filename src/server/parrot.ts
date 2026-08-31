import {getIntegrationSecret} from "@/server/integration-secrets";

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";

type JsonRecord=Record<string,unknown>;
export type ParrotStore={uuid:string;name:string;organizationUUID:string|null};
export type ParrotHealth={ok:true;stores:ParrotStore[];rateLimitRemaining:number|null;checkedAt:string};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function str(row:JsonRecord|null,key:string){const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null}
function messageFrom(payload:unknown,status:number){const row=record(payload);for(const key of ["error","message","detail","statusCode"]){const value=row?.[key];if(typeof value==="string"&&value.trim())return value.trim().slice(0,300)}return `Parrot request failed (${status}).`}

async function request(path:string){
  const token=await getIntegrationSecret(SECRET_NAME);
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(`${API_BASE}${path}`,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok)throw new Error(messageFrom(payload,response.status));
    const remainingHeader=response.headers.get("x-rate-limit-remaining");
    const remaining=remainingHeader!==null&&Number.isFinite(Number(remainingHeader))?Number(remainingHeader):null;
    return{payload,rateLimitRemaining:remaining};
  }finally{clearTimeout(timer)}
}

export async function getParrotStores():Promise<{stores:ParrotStore[];rateLimitRemaining:number|null}>{
  const {payload,rateLimitRemaining}=await request("/v1/stores");const root=record(payload);const rows=Array.isArray(root?.data)?root!.data:[];
  const stores=rows.map(record).filter(Boolean).map(row=>({uuid:str(row,"uuid")||"",name:str(row,"name")||"Unnamed store",organizationUUID:str(row,"organizationUUID")})).filter(store=>Boolean(store.uuid));
  return{stores,rateLimitRemaining};
}

export async function getParrotHealth():Promise<ParrotHealth>{
  const result=await getParrotStores();
  return{ok:true,stores:result.stores,rateLimitRemaining:result.rateLimitRemaining,checkedAt:new Date().toISOString()};
}
