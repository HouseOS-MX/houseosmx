import {returningGuestHistoryAllowed,withOptionalCloudbedsReads} from './cloudbeds-request';
import {cloudbedsOperationalRequest} from './cloudbeds-operational-request';
import {captureSupportingRefresh,sanitizeSupportingFailures,supportingFailureFromError,supportingInvalidResponse,unknownSupportingFailure,type SupportingFailureSummary} from './supporting-refresh-outcome';
type Row=Record<string,unknown>;
export type ArrivalProfileRecovery={status:'NOT_NEEDED'|'COMPLETE'|'PARTIAL'|'UNAVAILABLE';missingBefore:number;missingAfter:number;additionalIdentified:number;checkedAt:string|null;reason?:'BUDGET_DEFERRED'|'SOURCE_UNAVAILABLE'|'INVALID_RESPONSE';failureDiagnostics?:SupportingFailureSummary};
const object=(v:unknown):Row|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:null;
const text=(r:Row,keys:string[])=>{for(const k of keys){const v=r[k];if(typeof v==='string'&&v.trim())return v.trim();if(typeof v==='number'&&Number.isFinite(v))return String(v)}return null};
const day=(v:string|null)=>v&&/^\d{4}-\d{2}-\d{2}(?:$|T| )/.test(v)?v.slice(0,10):null;
const valid=(v:string|null)=>!!v&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const number=(r:Row,keys:string[])=>{for(const k of keys){const v=r[k];if((typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(Number(v)))return Number(v)}return null};
const expected=(r:Row)=>{const a=number(r,['adults','adultCount','numberOfAdults']),c=number(r,['children','childrenCount','numberOfChildren']);return number(r,['numberOfGuests','guestCount','guestsCount','totalGuests'])??(a!==null||c!==null?(a??0)+(c??0):null)};
function rows(payload:unknown){if(Array.isArray(payload))return payload;const root=object(payload),data=object(root?.data);for(const r of [root,data])for(const k of ['data','guests','items'])if(Array.isArray(r?.[k]))return r[k] as unknown[];throw Error('Guest list shape unavailable');}
/** One existing-cadence, exact-day source read; never creates a guest or joins names. */
export async function recoverArrivalProfiles(reservations:Row[],signals:Array<{reservationID:string;guestID:string|null}>,date:string,property:string){
 const candidates=reservations.flatMap(row=>{const id=text(row,['reservationID','reservationId','id']),start=day(text(row,['startDate','checkIn','checkInDate','checkinDate'])),end=day(text(row,['endDate','checkOut','checkOutDate','checkoutDate'])),count=expected(row),p=text(row,['propertyID','propertyId']);if(!id||p&&p!==property||start!==date||!valid(start)||!valid(end)||end!<start||!['confirmed','not_confirmed'].includes(text(row,['status','reservationStatus'])||'')||count===null||!Number.isSafeInteger(count)||count<=0)return[];const ids=new Set(signals.filter(g=>g.reservationID===id&&g.guestID).map(g=>g.guestID!));return ids.size<count?[{id,start,end,count,ids}]:[]});
 const before=candidates.reduce((n,c)=>n+c.count-c.ids.size,0),additional=new Map<string,Row[]>();
 const result:ArrivalProfileRecovery={status:before?'UNAVAILABLE':'NOT_NEEDED',missingBefore:before,missingAfter:before,additionalIdentified:0,checkedAt:null};
 if(!before)return{additional,result};
 let invalidResponse=false;
 try{
  if(!returningGuestHistoryAllowed()){result.reason='BUDGET_DEFERRED';return{additional,result};}
  await captureSupportingRefresh(async()=>{
  const payload=await withOptionalCloudbedsReads(()=>cloudbedsOperationalRequest('getGuestsByFilter',{propertyIDs:property,status:'not_checked_in',checkInFrom:date,checkInTo:date},true));
  const root=object(payload),data=object(root?.data),rootProperty=root&&text(root,['propertyID','propertyId']),dataProperty=data&&text(data,['propertyID','propertyId']);
  let supplied:unknown[];
  try{if(rootProperty&&rootProperty!==property||dataProperty&&dataProperty!==property)throw Error('Wrong property');supplied=rows(payload);if(supplied.length>500)throw Error('Guest list exceeds bounded source');}
  catch(error){invalidResponse=true;supportingInvalidResponse('getGuestsByFilter',payload);throw error;}
  for(const value of supplied){const row=object(value);if(!row)continue;const id=text(row,['reservationID','reservationId']),guestID=text(row,['guestID','guestId']),c=candidates.find(c=>c.id===id);if(!c||!guestID)continue;const p=text(row,['propertyID','propertyId']),start=text(row,['checkIn','startDate','checkInDate','checkinDate']),end=text(row,['checkOut','endDate','checkOutDate','checkoutDate']),status=text(row,['status','guestStatus','reservationStatus']);if(p&&p!==property||start&&day(start)!==c.start||end&&day(end)!==c.end||status&&!['not_checked_in','confirmed','not_confirmed'].includes(status))continue;if(c.ids.has(guestID))continue;c.ids.add(guestID);additional.set(c.id,[...(additional.get(c.id)||[]),{...row,guestID}]);result.additionalIdentified++;}
  result.missingAfter=candidates.reduce((n,c)=>n+Math.max(0,c.count-c.ids.size),0);result.status=candidates.every(c=>c.ids.size===c.count)?'COMPLETE':'PARTIAL';result.checkedAt=new Date().toISOString();
  });
 }catch(error){result.reason=invalidResponse?'INVALID_RESPONSE':'SOURCE_UNAVAILABLE';result.failureDiagnostics=sanitizeSupportingFailures(supportingFailureFromError(error)??unknownSupportingFailure('FRESH'));}
 return{additional,result};
}
