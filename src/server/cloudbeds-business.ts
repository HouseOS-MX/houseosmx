const PMS_BASE="https://api.cloudbeds.com/api/v1.3";
const ACCOUNTING_BASE="https://api.cloudbeds.com/accounting/v1.0";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type Row=Record<string,unknown>;

export type BookingSourceRow={sourceId:string|null;name:string;reservations:number;sharePct:number};
export type CloudbedsBusinessData={
  ok:true;
  asOf:string;
  propertyId:string;
  bookingMix:{status:"LIVE"|"PARTIAL"|"UNAVAILABLE";period:{from:string;to:string;basis:string};totalReservations:number;channels:BookingSourceRow[];note:string};
  balances:{status:"LIVE"|"PARTIAL"|"UNAVAILABLE";arrivalOutstanding:number|null;arrivalReservationsWithBalance:number;currency:string;depositPosted:number|null;depositPending:number|null;note:string};
};

const rec=(v:unknown):Row|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Row:null;
const str=(r:Row|null,keys:string[])=>{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="string"&&v.trim())return v.trim();if(typeof v==="number")return String(v)}return null};
const numberOrNull=(r:Row|null,keys:string[])=>{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="number"&&Number.isFinite(v))return v;if(typeof v==="string"&&v.trim()&&Number.isFinite(Number(v)))return Number(v)}return null};
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const monthStart=(date:string)=>`${date.slice(0,8)}01`;

function rows(payload:unknown):Row[]{
  if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
  const root=rec(payload);if(!root)return[];
  for(const key of ["data","reservations","sources","items","results"]){const value=root[key];if(Array.isArray(value))return value.map(rec).filter(Boolean) as Row[];const nested=rec(value);if(nested){for(const k of ["reservations","sources","items","results"]){const candidate=nested[k];if(Array.isArray(candidate))return candidate.map(rec).filter(Boolean) as Row[]}}}
  return[];
}

async function pmsGet(path:string,params:Record<string,string|number|boolean>={}){
  const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("CLOUDBEDS_API_KEY is not configured.");
  const url=new URL(`${PMS_BASE}/${path}`);url.searchParams.set("propertyID",PROPERTY_ID);for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  const response=await fetch(url,{cache:"no-store",headers:{accept:"application/json","x-api-key":key}});if(!response.ok)throw new Error(`Cloudbeds ${path} failed (${response.status}).`);return response.json() as Promise<unknown>;
}

async function reservations(from:string,to:string){
  const out:Row[]=[];
  for(let page=1;page<=20;page++){
    const payload=await pmsGet("getReservations",{checkInFrom:from,checkInTo:to,includeGuestsDetails:false,includeAllRooms:true,pageNumber:page,pageSize:100});
    const batch=rows(payload);out.push(...batch);if(batch.length<100)break;
  }
  return out;
}

async function sourceNames(){
  try{const payload=await pmsGet("getSources");const map=new Map<string,string>();for(const row of rows(payload)){const id=str(row,["sourceID","sourceId","id"]);const name=str(row,["sourceName","name","title"]);if(id&&name)map.set(id,name);}return map;}catch{return new Map<string,string>();}
}

function reservationSource(row:Row,names:Map<string,string>){
  const nested=rec(row.source);const id=str(row,["sourceID","sourceId","source_id"])||str(nested,["sourceID","sourceId","id"]);
  const name=str(row,["sourceName","source_name","bookingSource","channelName"])||str(nested,["sourceName","name","title"])||(id?names.get(id)||null:null);
  return{id,name};
}

function accountingToken(){return (process.env.CLOUDBEDS_ACCOUNTING_TOKEN||process.env.CLOUDBEDS_ACCESS_TOKEN||"").trim()}
async function depositBalance(){
  const token=accountingToken();if(!token)return null;
  const response=await fetch(`${ACCOUNTING_BASE}/deposits/balance`,{cache:"no-store",headers:{accept:"application/json",Authorization:`Bearer ${token}`,"X-Property-ID":PROPERTY_ID}});
  if(!response.ok)return null;const payload=await response.json() as unknown;const root=rec(payload);const data=rec(root?.data)??root;if(!data)return null;
  const scale=numberOrNull(data,["currencyScale","currency_scale","scale"]);if(scale===null)return null;
  const divisor=10**scale;const posted=numberOrNull(data,["postedBalance","posted_balance","balance"]);const pending=numberOrNull(data,["pendingBalance","pending_balance"]);const currency=str(data,["currency"])||"MXN";
  return{posted:posted===null?null:posted/divisor,pending:pending===null?null:pending/divisor,currency};
}

export async function getCloudbedsBusinessData():Promise<CloudbedsBusinessData>{
  const today=localDate();const from=monthStart(today);
  const [periodReservations,names,deposits]=await Promise.all([reservations(from,today),sourceNames(),depositBalance()]);
  const active=periodReservations.filter(row=>!["canceled","cancelled","no_show"].includes((str(row,["status","reservationStatus"])||"").toLowerCase()));
  const counts=new Map<string,{id:string|null;name:string;count:number}>();
  for(const row of active){const source=reservationSource(row,names);if(!source.name)continue;const key=source.id||source.name.toLowerCase();const current=counts.get(key)||{id:source.id,name:source.name,count:0};current.count+=1;counts.set(key,current);}
  const known=[...counts.values()];const sourceTotal=known.reduce((sum,row)=>sum+row.count,0);
  const channels=known.map(row=>({sourceId:row.id,name:row.name,reservations:row.count,sharePct:sourceTotal?Math.round(row.count/sourceTotal*10000)/100:0})).sort((a,b)=>b.reservations-a.reservations||a.name.localeCompare(b.name));

  const todays=periodReservations.filter(row=>(str(row,["startDate","checkIn","checkInDate","checkinDate"])||"").slice(0,10)===today&&!["canceled","cancelled","no_show"].includes((str(row,["status","reservationStatus"])||"").toLowerCase()));
  let arrivalOutstanding=0,withBalance=0,currency="MXN";
  for(const row of todays){const balance=numberOrNull(row,["balance","balanceDue","outstandingBalance"]);if(balance!==null){arrivalOutstanding+=balance;withBalance+=1;}currency=(str(row,["currency","currencyCode"])||currency).toUpperCase();}
  if(deposits?.currency)currency=deposits.currency.toUpperCase();
  return{ok:true,asOf:new Date().toISOString(),propertyId:PROPERTY_ID,
    bookingMix:{status:channels.length?"LIVE":active.length?"PARTIAL":"UNAVAILABLE",period:{from,to:today,basis:"Reservations with check-in during month to date; cancelled/no-show excluded"},totalReservations:sourceTotal,channels,note:channels.length?"Only source names actually returned by Cloudbeds are shown.":"Cloudbeds returned reservations but no validated source names; no channels are inferred."},
    balances:{status:withBalance||deposits?"LIVE":todays.length?"PARTIAL":"UNAVAILABLE",arrivalOutstanding:withBalance?Math.round(arrivalOutstanding*100)/100:null,arrivalReservationsWithBalance:withBalance,currency,depositPosted:deposits?.posted??null,depositPending:deposits?.pending??null,note:"Arrival outstanding uses reservation balance returned by Cloudbeds. Deposit balances use Cloudbeds Accounting only when currency scale is explicitly returned."}
  };
}
