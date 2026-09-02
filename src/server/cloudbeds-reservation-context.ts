const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type Row=Record<string,unknown>;
export type ReservationCustomField={name:string;value:string};
export type CloudbedsReservationContext={ok:true;reservationID:string;source:"CLOUDBEDS_RESERVATION";guestRequirements:string[];customFields:ReservationCustomField[];notes:string[];fetchedAt:string};
const record=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():typeof value==="number"?String(value):null;
const uniq=(items:string[])=>[...new Set(items.map(value=>value.trim()).filter(Boolean))];
function dataRoot(value:unknown){const root=record(value),data=record(root?.data);return data||root;}
function valuesFromUnknown(value:unknown):string[]{
 if(Array.isArray(value))return value.flatMap(item=>{if(typeof item==="string"||typeof item==="number")return [String(item)];const row=record(item);if(!row)return[];const label=text(row.name)||text(row.label)||text(row.requirement)||text(row.title),val=text(row.value)||text(row.text)||text(row.description);return[label&&val?`${label}: ${val}`:val||label].filter(Boolean) as string[]});
 const row=record(value);if(row)return Object.entries(row).flatMap(([key,val])=>{const v=text(val);return v?[`${key}: ${v}`]:[]});
 const direct=text(value);return direct?[direct]:[];
}
export function normalizeReservationDetails(payload:unknown){
 const root=dataRoot(payload),reservation=record(root?.reservation)||root,guest=record(reservation?.guest)||record(reservation?.primaryGuest)||record(reservation?.guestDetails);
 const requirements=uniq(["guestRequirements","requirements","specialRequests"].flatMap(key=>valuesFromUnknown(reservation?.[key])).concat(["guestRequirements","requirements","specialRequests"].flatMap(key=>valuesFromUnknown(guest?.[key]))));
 const customRaw=reservation?.customFields??root?.customFields;const customFields:ReservationCustomField[]=[];
 if(Array.isArray(customRaw))for(const item of customRaw){const row=record(item);if(!row)continue;const name=text(row.name)||text(row.label)||text(row.shortcode)||text(row.fieldName),value=text(row.value)||text(row.customFieldValue)||text(row.text);if(name&&value)customFields.push({name,value});}
 else{const row=record(customRaw);if(row)for(const [name,val] of Object.entries(row)){const value=text(val);if(value)customFields.push({name,value});}}
 return{guestRequirements:requirements,customFields};
}
export function normalizeReservationNotes(payload:unknown){
 const root=dataRoot(payload),candidates=Array.isArray(root)?root:Array.isArray(root?.notes)?root!.notes:Array.isArray(record(root?.data)?.notes)?record(root?.data)!.notes:Array.isArray(record(payload)?.data)?record(payload)!.data:[];
 const notes=(candidates as unknown[]).flatMap(item=>{if(typeof item==="string")return[item];const row=record(item);if(!row)return[];const value=text(row.reservationNote)||text(row.note)||text(row.text)||text(row.message)||text(row.description);return value?[value]:[]});
 return uniq(notes);
}
async function request(endpoint:string,params:Record<string,string|boolean>){
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");const url=new URL(`${API_BASE}/${endpoint}`);url.searchParams.set("propertyID",PROPERTY_ID);for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
 try{const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey}});const raw=await response.text();let payload:unknown=null;try{payload=raw?JSON.parse(raw):null}catch{payload=raw}if(!response.ok){const row=record(payload);throw new Error(text(row?.message)||text(row?.error)||`Cloudbeds ${endpoint} failed (${response.status}).`)}return payload;}finally{clearTimeout(timer)}
}
export async function getCloudbedsReservationContext(reservationID:string):Promise<CloudbedsReservationContext>{
 const [detailResult,notesResult]=await Promise.allSettled([request("getReservation",{reservationID,includeGuestRequirements:true}),request("getReservationNotes",{reservationID})]);
 if(detailResult.status==="rejected"&&notesResult.status==="rejected")throw detailResult.reason;
 const detail=detailResult.status==="fulfilled"?normalizeReservationDetails(detailResult.value):{guestRequirements:[],customFields:[]},notes=notesResult.status==="fulfilled"?normalizeReservationNotes(notesResult.value):[];
 return{ok:true,reservationID,source:"CLOUDBEDS_RESERVATION",guestRequirements:detail.guestRequirements,customFields:detail.customFields,notes,fetchedAt:new Date().toISOString()};
}
