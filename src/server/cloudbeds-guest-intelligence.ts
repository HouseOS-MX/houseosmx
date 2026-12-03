import {committedRevenueGuestHistoryActive,returningGuestHistoryAllowed} from './cloudbeds-request';
import {cloudbedsOperationalRequest} from './cloudbeds-operational-request';
import {summarizeReturningGuests} from '@/domain/returning-guests';
import type {GuestNationalityTruth} from "./cloudbeds-nationalities";
import type {CanonicalCountryContextGaps} from "./cloudbeds-nationalities";
import {recoverArrivalProfiles,type ArrivalProfileRecovery} from './cloudbeds-arrival-profiles';
const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export const BIRTHDAY_HORIZON_DAYS=7;
type Row=Record<string,unknown>;
export type GuestNationality={code:string|null;name:string};
export type GuestNationalityCount={code:string|null;name:string;count:number};
export type GuestNationalitySummary={countries:GuestNationalityCount[];representedGuests:number;unknownGuests:number;totalGuests:number};
export type GuestCountriesRepresented=GuestNationalitySummary&{uniqueCountries:number;fromExplicitNationality:number;fromResidenceFallback:number};
export type GuestNationalityDiagnostics={source:"getReservations"|"getGuestsByFilter"|"canonical-fallback"|"reservation-details-only";candidates:number;directNationalities:number;profileLookups:number;reservationLookups?:number;emptyProfiles?:number;lookupFailures:number;countryFallbacks?:number};
export type GuestTruthCounts={KNOWN:number;UNKNOWN:number;CONFLICT:number;INCOMPLETE:number;total:number};
export type GuestSignal={reservationID:string;guestID:string|null;guestName:string;birthDate:string|null;checkIn:string|null;checkOut:string|null;status:string;birthdayToday:boolean;birthdayDate:string|null;birthdayInDays:number|null;balance:number|null;currency:string|null;stayCount:number|null;returning:boolean|null;lastStayDate:string|null;returningHistory?:{checkedAt:string;confirmedAt:string|null;retained?:true};nationalityCode:string|null;nationalityName:string|null};
export type GuestStay={reservationID:string;checkIn:string|null;checkOut:string|null;status:string};
export type GuestStayHistory={ok:true;guestID:string;stayCount:number;returning:boolean;stays:GuestStay[];source:"CLOUDBEDS_PMS";asOf:string};
export type CloudbedsGuestIntelligence={ok:true;date:string;asOf:string;source:"CLOUDBEDS_PMS"|"SYNTHETIC_PREVIEW";guestNationalityBasis:"EXPLICIT_NATIONALITY_FIELDS_ONLY";residenceCountryBasis:"PROFILE_COUNTRY_FIELDS_ONLY";guestCountriesRepresented?:GuestCountriesRepresented;countryContextGaps?:CanonicalCountryContextGaps;countryContextEvidence?:GuestNationalityTruth[];guests:GuestSignal[];birthdays:GuestSignal[];upcomingBirthdays:GuestSignal[];birthdayHorizonDays:number;birthdayHorizonEnd:string;returningGuests:number|null;returningGuestsBasis?:"COMPLETED_PRIOR_GUEST_ID_STAYS";returningGuestsStatus:"LIVE"|"PARTIAL"|"UNAVAILABLE";historyEnriched:number;returningHistoryPropertyID?:string;arrivalOutstanding:number|null;currency:string|null;nationalities:GuestNationalitySummary;residenceCountries:GuestNationalitySummary;nationalityTruth:GuestTruthCounts;residenceCountryTruth:GuestTruthCounts;nationalityDiagnostics:GuestNationalityDiagnostics;arrivalProfileRecovery?:ArrivalProfileRecovery};
const rec=(v:unknown):Row|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Row:null;
const rows=(v:unknown):Row[]=>{if(Array.isArray(v))return v.map(rec).filter(Boolean) as Row[];const r=rec(v);if(!r)return[];if(Array.isArray(r.data))return r.data.map(rec).filter(Boolean) as Row[];const d=rec(r.data);if(d&&Array.isArray(d.reservations))return d.reservations.map(rec).filter(Boolean) as Row[];if(Array.isArray(r.reservations))return r.reservations.map(rec).filter(Boolean) as Row[];return[]};
const str=(r:Row|null,keys:string[])=>{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="string"&&v.trim())return v.trim();if(typeof v==="number")return String(v)}return null};
const num=(r:Row|null,keys:string[])=>{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="number"&&Number.isFinite(v))return v;if(typeof v==="string"&&v.trim()&&Number.isFinite(Number(v)))return Number(v)}return null};
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const dateOnly=(value:string|null)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const utcDate=(value:string)=>new Date(`${value}T00:00:00Z`);
const addDays=(value:string,days:number)=>{const date=utcDate(value);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10)};
const daysBetween=(from:string,to:string)=>Math.round((utcDate(to).getTime()-utcDate(from).getTime())/86400000);
const validDate=(value:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=utcDate(value);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value};
const nationalityAliases:Record<string,string>={US:"United States",GB:"United Kingdom",CZ:"Czech Republic",TR:"Turkey",KR:"South Korea",RU:"Russia",VN:"Vietnam"};
const countryNameAliases:Record<string,string>={usa:"US",unitedstates:"US",unitedstatesofamerica:"US",uk:"GB",greatbritain:"GB",unitedkingdom:"GB",czechrepublic:"CZ",southkorea:"KR",russia:"RU",vietnam:"VN",turkey:"TR",turkiye:"TR",mexico:"MX"};
const aliasKey=(value:string)=>value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
export function normalizeGuestCountry(value:string|null):GuestNationality|null{
  const raw=value?.trim();if(!raw)return null;
  const code=/^[A-Za-z]{2}$/.test(raw)?raw.toUpperCase():countryNameAliases[aliasKey(raw)]||null;
  if(code){
    let name=nationalityAliases[code]||code;
    if(name===code){try{name=new Intl.DisplayNames(["en"],{type:"region"}).of(code)||code}catch{}}
    return{code,name};
  }
  return{code:null,name:raw};
}
export function summarizeGuestNationalities(guests:Array<Pick<GuestSignal,"nationalityCode"|"nationalityName">>):GuestNationalitySummary{
  const counts=new Map<string,GuestNationalityCount>();let representedGuests=0;
  for(const guest of guests){const country=normalizeGuestCountry(guest.nationalityCode||guest.nationalityName);if(!country)continue;representedGuests++;const key=country.code||country.name.toLowerCase();const current=counts.get(key);if(current)current.count+=1;else counts.set(key,{...country,count:1});}
  const countries=[...counts.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
  return{countries,representedGuests,unknownGuests:Math.max(0,guests.length-representedGuests),totalGuests:guests.length};
}
export function isCurrentInHouseGuest(signal:Pick<GuestSignal,"status"|"checkIn"|"checkOut">,date:string){
  if(signal.status.trim().toLowerCase()!=="checked_in")return false;
  const checkIn=dateOnly(signal.checkIn),checkOut=dateOnly(signal.checkOut);
  if(checkIn&&checkIn>date)return false;
  if(checkOut&&checkOut<date)return false;
  return true;
}
export function summarizeStayHistoryForCurrent(stays:GuestStay[],current:Pick<GuestSignal,"reservationID"|"checkIn">,date:string,complete=true){
  const currentStart=dateOnly(current.checkIn)||date;
  const previous=stays.filter(stay=>{
    if(stay.reservationID===current.reservationID||!["checked_out","checkedout","completed"].includes(stay.status.trim().toLowerCase()))return false;
    const checkOut=dateOnly(stay.checkOut);
    if(checkOut)return checkOut<currentStart;
    const checkIn=dateOnly(stay.checkIn),status=stay.status.trim().toLowerCase();
    return Boolean(checkIn&&checkIn<currentStart&&["checked_out","checkedout","completed"].includes(status));
  }).sort((a,b)=>(b.checkIn||"").localeCompare(a.checkIn||""));
  const observedCurrent=stays.some(stay=>stay.reservationID===current.reservationID);
  const knownNegative=complete&&observedCurrent&&stays.every(stay=>{
    const start=dateOnly(stay.checkIn),end=dateOnly(stay.checkOut);
    return Boolean(start&&end&&validDate(start)&&validDate(end)&&end>=start&&["checked_in","checked_out","checkedout","completed","confirmed","not_confirmed"].includes(stay.status.trim().toLowerCase()));
  });
  return{stayCount:previous.length||knownNegative?1+previous.length:null,returning:previous.length?true:knownNegative?false:null,lastStayDate:previous[0]?.checkIn||null};
}
export function birthdayDateWithinStay(birthDate:string|null,checkIn:string|null,checkOut:string|null,horizonStart:string,horizonEnd:string){
  if(!birthDate||!validDate(birthDate)||!validDate(horizonStart)||!validDate(horizonEnd)||horizonEnd<horizonStart)return null;
  const stayStart=dateOnly(checkIn)||horizonStart,stayEnd=dateOnly(checkOut)||horizonEnd;
  const activeStart=stayStart>horizonStart?stayStart:horizonStart,activeEnd=stayEnd<horizonEnd?stayEnd:horizonEnd;
  if(activeEnd<activeStart)return null;
  const monthDay=birthDate.slice(5);
  for(let year=Number(activeStart.slice(0,4));year<=Number(activeEnd.slice(0,4));year++){
    const candidate=`${year}-${monthDay}`;
    if(validDate(candidate)&&candidate>=activeStart&&candidate<=activeEnd)return candidate;
  }
  return null;
}
const request=(params:Record<string,string|number|boolean>)=>cloudbedsOperationalRequest('getReservations',params);
async function requestAll(params:Record<string,string|number|boolean>){const found:Row[]=[];for(let pageNumber=1;pageNumber<=5;pageNumber++){const payload=await request({...params,pageNumber,pageSize:100});const batch=rows(payload);found.push(...batch);if(batch.length<100)break}return found}
function guestRows(reservation:Row){
 const nested=Array.isArray(reservation.guests)?reservation.guests.map(rec).filter(Boolean) as Row[]:[],primary=rec(reservation.guest)||rec(reservation.primaryGuest)||rec(reservation.guestDetails);
 const supplied=rec(reservation.guestList),listed=supplied?Object.entries(supplied).map(([key,value])=>{const g=rec(value);return{...g,guestID:str(g,['guestID','guestId'])||key,...(typeof value==='string'?{guestName:value}:{})};}):[];
 const base=nested.length?nested:primary?[primary]:[reservation],identified=new Map<string,Row>(),unidentified:Row[]=[];
 for(const g of [...base,...listed]){
  const guestID=str(g,g===reservation?['guestID','guestId']:['guestID','guestId','id']);
  if(guestID)identified.set(guestID,{...identified.get(guestID),...g,guestID});
  else if(g!==reservation||listed.length===0)unidentified.push(g);
 }
 return [...identified.values(),...unidentified];
}
function normalize(reservation:Row,date:string,horizonEnd:string):GuestSignal[]{
 if(str(reservation,['propertyID','propertyId'])&&str(reservation,['propertyID','propertyId'])!==PROPERTY_ID)return[];
 const reservationID=str(reservation,['reservationID','reservationId','id'])||'unknown',checkIn=str(reservation,['startDate','checkIn','checkInDate','checkinDate']),checkOut=str(reservation,['endDate','checkOut','checkOutDate','checkoutDate']),status=str(reservation,['status','reservationStatus'])||'unknown',balance=num(reservation,['balance','balanceDue','outstandingBalance']),currency=str(reservation,['currency','currencyCode']);
 const primary=rec(reservation.guest)||rec(reservation.primaryGuest)||rec(reservation.guestDetails),primaryID=str(reservation,['guestID','guestId'])||str(primary,['guestID','guestId','id']);
 return guestRows(reservation).map(g=>{
  const guestID=str(g,g===reservation?['guestID','guestId']:['guestID','guestId','id']),first=str(g,['guestFirstName','firstName'])||'',last=str(g,['guestLastName','lastName'])||'';
  const guestName=`${first} ${last}`.trim()||str(g,['guestName','name'])||(guestID&&guestID===primaryID?str(reservation,['guestName']):null)||'Guest';
  const birthDate=str(g,['guestBirthDate','birthDate','dateOfBirth']),birthdayDate=birthdayDateWithinStay(birthDate,checkIn,checkOut,date,horizonEnd),nationality=normalizeGuestCountry(str(g,['guestNationality','guestNationalityCode','nationality','nationalityCode','customerNationality']));
  return{reservationID,guestID,guestName,birthDate,checkIn,checkOut,status,birthdayToday:birthdayDate===date,birthdayDate,birthdayInDays:birthdayDate?daysBetween(date,birthdayDate):null,balance,currency,stayCount:null,returning:null,lastStayDate:null,nationalityCode:nationality?.code||null,nationalityName:nationality?.name||null};
 });
}
const dedupe=(guestRows:GuestSignal[])=>{const seen=new Set<string>();return guestRows.filter(g=>{const key=`${g.reservationID}:${g.guestID||g.guestName}`;if(seen.has(key))return false;seen.add(key);return true})};
type RetainedGuestHistory=GuestStayHistory&{complete:boolean};
const HISTORY_CACHE_MS=15*60*1000;
const historyCache=new Map<string,{expires:number;value:RetainedGuestHistory}>();
async function readGuestStayHistory(guestID:string,stopAt?:number):Promise<RetainedGuestHistory|null>{
 const clean=guestID.trim();if(!clean)throw new Error("guestID is required.");
 const tail=committedRevenueGuestHistoryActive();
 const cached=historyCache.get(clean);if(cached&&cached.expires>Date.now()&&(!(tail||stopAt!==undefined)||cached.value.complete))return cached.value;
 const found:Row[]=[];let complete=false;
 for(let pageNumber=1;pageNumber<=5;pageNumber++){
  if(stopAt!==undefined&&Date.now()>=stopAt){if(pageNumber===1)return null;break;}
  if((tail||pageNumber>1)&&!returningGuestHistoryAllowed()){if(pageNumber===1)return null;break;}
  const payload=await request({propertyID:PROPERTY_ID,guestID:clean,includeGuestsDetails:false,includeAllRooms:false,pageNumber,pageSize:100,sortByRecent:true});
  const root=rec(payload),data=root?.data;
  if(root?.success===false||!(Array.isArray(payload)||Array.isArray(data)||Array.isArray(rec(data)?.reservations)||Array.isArray(root?.reservations)))throw new Error("Cloudbeds guest history did not return a valid reservation list.");
  const batch=rows(payload);
  if(batch.some(row=>!str(row,["reservationID","reservationId","id"])||(str(row,["propertyID"])&&str(row,["propertyID"])!==PROPERTY_ID)))throw new Error("Cloudbeds guest history contains unidentified or wrong-property reservations.");
  found.push(...batch);if(batch.length<100){complete=true;break;}
 }
 const seen=new Set<string>();
 const stays=found.map(r=>({reservationID:str(r,["reservationID","reservationId","id"])!,checkIn:str(r,["startDate","checkIn","checkInDate","checkinDate"]),checkOut:str(r,["endDate","checkOut","checkOutDate","checkoutDate"]),status:str(r,["status","reservationStatus"])||"unknown"})).filter(stay=>{
  if(seen.has(stay.reservationID))return false;seen.add(stay.reservationID);return !["canceled","cancelled","no_show"].includes(stay.status.toLowerCase());
 }).sort((a,b)=>(b.checkIn||"").localeCompare(a.checkIn||""));
 const value={ok:true as const,guestID:clean,stayCount:stays.length,returning:stays.length>1,stays,complete,source:"CLOUDBEDS_PMS" as const,asOf:new Date().toISOString()};
 // A tail that ran out of time must be eligible for a genuine retry, not reused
 // as a completed negative for fifteen minutes. Its checkedAt still orders fairness.
 if((!tail&&stopAt===undefined)||complete)historyCache.set(clean,{expires:Date.now()+HISTORY_CACHE_MS,value});return value;
}
export async function getCloudbedsGuestStayHistory(guestID:string):Promise<GuestStayHistory>{
 const history=await readGuestStayHistory(guestID);if(!history)throw new Error('Guest history was not admitted; confirmation is unavailable.');
 const {complete:_complete,...value}=history;
 // Preserve the existing public history limit. Classification uses the complete
 // bounded source internally, before this display-only truncation.
 return{...value,stays:value.stays.slice(0,10)};
}
function returningPopulationRepresented(reservations:Row[],guests:GuestSignal[]){
 if(reservations.length>=500)return false;
 return reservations.every(reservation=>{
  const id=str(reservation,["reservationID","reservationId","id"]);
  const represented=new Set(guests.filter(g=>g.reservationID===id&&g.guestID).map(g=>g.guestID));
  const list=rec(reservation.guestList);
  if(list&&Object.entries(list).some(([key,value])=>!represented.has(str(rec(value),["guestID","guestId"])||key)))return false;
  const adults=num(reservation,["adults","adultCount","numberOfAdults"]),children=num(reservation,["children","childrenCount","numberOfChildren"]);
  const expected=num(reservation,["numberOfGuests","guestCount","guestsCount","totalGuests"])??(adults!==null||children!==null?(adults??0)+(children??0):list?Object.keys(list).length:null);
  return expected!==null&&Number.isInteger(expected)&&expected>0&&represented.size>=expected;
 });
}
export type DeferredGuestHistory={source:CloudbedsGuestIntelligence;enrich:(lookupLimit?:number,stopAt?:number)=>Promise<CloudbedsGuestIntelligence>};
export async function getCloudbedsGuestIntelligence(options:{enrichHistory?:boolean;previous?:CloudbedsGuestIntelligence|null;deferHistory?:(phase:DeferredGuestHistory)=>void}={}):Promise<CloudbedsGuestIntelligence>{
  const date=localDate(),birthdayHorizonEnd=addDays(date,BIRTHDAY_HORIZON_DAYS-1);const common={propertyID:PROPERTY_ID,includeGuestsDetails:true,includeGuestRequirements:true,includeAllRooms:true,datesQueryMode:"rooms"};
  const [upcomingReservations,inHouseReservations]=await Promise.all([requestAll({...common,checkInFrom:date,checkInTo:birthdayHorizonEnd}),requestAll({...common,status:"checked_in"})]);
  let upcomingSignals=dedupe(upcomingReservations.flatMap(r=>normalize(r,date,birthdayHorizonEnd)));
  const recovered=await recoverArrivalProfiles(upcomingReservations,upcomingSignals,date,PROPERTY_ID);
  if(recovered.additional.size)upcomingSignals=dedupe(upcomingReservations.flatMap(r=>{const id=str(r,["reservationID","reservationId","id"]),extra=id?recovered.additional.get(id):undefined;return normalize(extra?{...r,guests:[...guestRows(r).map(g=>g===r?{...g,id:undefined}:g),...extra]}:r,date,birthdayHorizonEnd)}));const inHouseSignals=dedupe(inHouseReservations.flatMap(r=>normalize(r,date,birthdayHorizonEnd))).filter(g=>isCurrentInHouseGuest(g,date));
  let nationalities=summarizeGuestNationalities(inHouseSignals),residenceCountries=summarizeGuestNationalities([]),guestCountriesRepresented:GuestCountriesRepresented={...nationalities,uniqueCountries:nationalities.countries.length,fromExplicitNationality:nationalities.representedGuests,fromResidenceFallback:0};
  let nationalityTruth:GuestTruthCounts={KNOWN:nationalities.representedGuests,UNKNOWN:nationalities.unknownGuests,CONFLICT:0,INCOMPLETE:0,total:nationalities.totalGuests},residenceCountryTruth:GuestTruthCounts={KNOWN:0,UNKNOWN:inHouseSignals.length,CONFLICT:0,INCOMPLETE:0,total:inHouseSignals.length};
  let countryContextGaps:CanonicalCountryContextGaps|undefined;
  let countryContextEvidence:GuestNationalityTruth[]|undefined;
  let nationalityDiagnostics:GuestNationalityDiagnostics={source:"reservation-details-only",candidates:inHouseSignals.length,directNationalities:nationalities.representedGuests,profileLookups:0,lookupFailures:0};
  try{
    const {getCloudbedsInHouseNationalitySummary}=await import("@/server/cloudbeds-nationalities");
    const enriched=await getCloudbedsInHouseNationalitySummary(inHouseSignals,date);
    nationalities=enriched.nationalities;
    residenceCountries=enriched.residenceCountries;
    guestCountriesRepresented=enriched.guestCountriesRepresented;
    countryContextGaps=enriched.countryContextGaps;
    countryContextEvidence=enriched.guests;
    nationalityTruth=enriched.nationalityTruth;
    residenceCountryTruth=enriched.residenceCountryTruth;
    nationalityDiagnostics=enriched.diagnostics;
  }catch{}
  let guests=dedupe([...upcomingSignals.filter(g=>dateOnly(g.checkIn)===date),...inHouseSignals]);
  const birthdayCandidates=dedupe([...upcomingSignals,...inHouseSignals]).filter(g=>g.birthdayDate!==null).sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));
  const enrich=options.enrichHistory!==false;
  const currentReservations=[...upcomingReservations.filter(r=>dateOnly(str(r,["startDate","checkIn","checkInDate","checkinDate"]))===date),...inHouseReservations];
  const populationRepresented=returningPopulationRepresented(currentReservations,guests);
  const history=await enrichReturningHistory(guests,date,populationRepresented,options.previous,enrich,!options.deferHistory);
  guests=history.guests;
  const arrivalsToday=guests.filter(g=>dateOnly(g.checkIn)===date);const balances=arrivalsToday.map(g=>g.balance).filter((x):x is number=>x!==null);const arrivalOutstanding=balances.length?Math.round(balances.reduce((a,b)=>a+b,0)*100)/100:null;const currency=arrivalsToday.map(g=>g.currency).find(Boolean)||null;
  const value:CloudbedsGuestIntelligence={arrivalProfileRecovery:recovered.result,ok:true,date,asOf:new Date().toISOString(),source:"CLOUDBEDS_PMS",guestNationalityBasis:"EXPLICIT_NATIONALITY_FIELDS_ONLY",residenceCountryBasis:"PROFILE_COUNTRY_FIELDS_ONLY",guestCountriesRepresented,...history,birthdays:birthdayCandidates.filter(g=>g.birthdayToday),upcomingBirthdays:birthdayCandidates,birthdayHorizonDays:BIRTHDAY_HORIZON_DAYS,birthdayHorizonEnd,returningGuestsBasis:"COMPLETED_PRIOR_GUEST_ID_STAYS",returningHistoryPropertyID:PROPERTY_ID,arrivalOutstanding,currency,nationalities,residenceCountries,nationalityTruth,residenceCountryTruth,nationalityDiagnostics,...(countryContextGaps?{countryContextGaps,countryContextEvidence}:{})};
  if(enrich&&options.deferHistory)options.deferHistory({source:value,enrich:async(lookupLimit,stopAt)=>({...value,...await enrichReturningHistory(value.guests,date,populationRepresented,value,true,true,lookupLimit,stopAt)})});
  return value;
}

/** Same classification/expiry/fairness rules; only new lookups may be deferred. */
async function enrichReturningHistory(guests:GuestSignal[],date:string,populationRepresented:boolean,previous:CloudbedsGuestIntelligence|null|undefined,enrich:boolean,lookups:boolean,lookupLimit=20,stopAt?:number){
  const eligible=(g:GuestSignal)=>{const start=dateOnly(g.checkIn),end=dateOnly(g.checkOut);return Boolean(g.guestID&&g.reservationID&&g.reservationID!=='unknown'&&start&&end&&validDate(start)&&validDate(end)&&end>=start&&start<=date&&end>=date&&(g.status==='checked_in'||start===date&&['confirmed','not_confirmed'].includes(g.status)));};
  const allIds=[...new Set(guests.filter(eligible).map(g=>g.guestID).filter((x):x is string=>Boolean(x)))];
  let historyEnriched=0;
  if(enrich){
    // Progress travels in the existing canonical snapshot, so a cold function
    // does not restart at the same first twenty guests. It is scoped to this
    // property, calendar date and exact current stay; timestamps never renew on reuse.
    const retained=previous?.source==="CLOUDBEDS_PMS"&&previous.date===date&&previous.returningGuestsBasis==="COMPLETED_PRIOR_GUEST_ID_STAYS"&&previous.returningHistoryPropertyID===PROPERTY_ID?previous.guests:[];
    const key=(g:GuestSignal)=>JSON.stringify([g.guestID,g.reservationID,g.checkIn,g.checkOut]);
    const prior=new Map(retained.filter(eligible).map(g=>[key(g),g]));
    const fresh=(at:string|null|undefined)=>Boolean(at&&Number.isFinite(Date.parse(at))&&Date.parse(at)<=Date.now()&&Date.now()-Date.parse(at)<HISTORY_CACHE_MS);
    // Positive prior-stay evidence is distinct from fresh history coverage. It
    // can remain visible only on the exact, still eligible current stay. A new
    // successful history response below remains authoritative, including corrections.
    const retainedPositive=(g:GuestSignal)=>{
      const start=dateOnly(g.checkIn),end=dateOnly(g.checkOut),history=g.returningHistory;
      const confirmed=Date.parse(history?.confirmedAt||''),checked=Date.parse(history?.checkedAt||''),snapshotAt=Date.parse(previous?.asOf||'');
      return g.returning===true&&Boolean(g.guestID&&g.reservationID&&g.reservationID!=='unknown'&&start&&end&&validDate(start)&&validDate(end)&&end>=start&&start<=date&&end>=date)
        &&(g.status==='checked_in'||(['confirmed','not_confirmed'].includes(g.status)&&start===date))
        &&Number.isFinite(confirmed)&&Number.isFinite(checked)&&confirmed<=checked&&checked<=Date.now()
        // History may be confirmed by the post-commit tail after the original
        // membership clock. Both clocks retain their independent meanings.
        &&Number.isFinite(snapshotAt)&&snapshotAt<=Date.now();
    };
    const reusable=(g:GuestSignal)=>fresh(g.returningHistory?.checkedAt)&&fresh(g.returningHistory?.confirmedAt);
    const apply=(g:GuestSignal,h:RetainedGuestHistory,checkedAt:string):GuestSignal=>{const summary=summarizeStayHistoryForCurrent(h.stays,g,date,h.complete);return{...g,...summary,returningHistory:{checkedAt,confirmedAt:(committedRevenueGuestHistoryActive()||stopAt!==undefined)&&!h.complete&&summary.returning!==true?null:h.asOf}};};
    guests=guests.map(g=>{
      if(!eligible(g))return g;
      const old=g.guestID?prior.get(key(g)):undefined;
      const cached=g.guestID?historyCache.get(g.guestID):undefined;
      if(cached&&cached.expires>Date.now()&&fresh(cached.value.asOf)&&(!old?.returningHistory?.confirmedAt||Date.parse(cached.value.asOf)>=Date.parse(old.returningHistory.confirmedAt)))return apply(g,cached.value,cached.value.asOf);
      if(!old?.returningHistory)return g;
      const history=old.returningHistory;
      // A failed/unchecked history can carry retry order, never a fabricated negative.
      if(fresh(history.checkedAt)&&fresh(history.confirmedAt))return{...g,returning:old.returning,stayCount:old.stayCount,lastStayDate:old.lastStayDate,returningHistory:history};
      return retainedPositive(old)?{...g,returning:true,stayCount:old.stayCount,lastStayDate:old.lastStayDate,returningHistory:{...history,retained:true}}:{...g,returningHistory:history};
    });
    const candidates=allIds.map(id=>({id,rows:guests.filter(g=>g.guestID===id)})).filter(item=>item.rows.some(g=>!reusable(g)));
    const attempted=(item:typeof candidates[number])=>Math.min(...item.rows.map(g=>{const at=Date.parse(g.returningHistory?.checkedAt||"");return Number.isFinite(at)&&at<=Date.now()?at:0}));
    const arrival=(item:typeof candidates[number])=>item.rows.some(g=>dateOnly(g.checkIn)===date&&['confirmed','not_confirmed'].includes(g.status))?0:1;
    candidates.sort((a,b)=>arrival(a)-arrival(b)||attempted(a)-attempted(b)); // Today's expected arrivals first; oldest/unattempted remains fair within each group.
    const ids=candidates.slice(0,Number.isSafeInteger(lookupLimit)?Math.max(0,Math.min(20,lookupLimit)):0).map(item=>item.id);
    // The post-commit tail checks every guest/page sequentially; other callers
    // keep their original SECONDARY reserve and four-guest fan-out.
    const width=committedRevenueGuestHistoryActive()||stopAt!==undefined?1:4;
    for(let offset=0;lookups&&offset<ids.length;offset+=width){
      if(stopAt!==undefined&&Date.now()>=stopAt||!returningGuestHistoryAllowed())break;
      const batch=ids.slice(offset,offset+width),results=await Promise.allSettled(batch.map(id=>readGuestStayHistory(id,stopAt)));
      const map=new Map(batch.map((id,index)=>[id,results[index]]));
      guests=guests.map(g=>{
        if(!eligible(g))return g;
        const result=g.guestID?map.get(g.guestID):undefined;if(!result)return g;
        if(result.status==="fulfilled")return result.value?apply(g,result.value,new Date().toISOString()):g;
        if(fresh(g.returningHistory?.confirmedAt))return g;
        return retainedPositive(g)?{...g,returningHistory:{...g.returningHistory!,checkedAt:new Date().toISOString(),retained:true}}:{...g,returning:null,stayCount:null,lastStayDate:null,returningHistory:{checkedAt:new Date().toISOString(),confirmedAt:null}};
      });
    }
    historyEnriched=new Set(guests.filter(g=>eligible(g)&&fresh(g.returningHistory?.confirmedAt)).map(g=>g.guestID)).size;
  }
  const coverageStatus=!enrich?"UNAVAILABLE":allIds.length>0&&historyEnriched===allIds.length&&populationRepresented?"LIVE":historyEnriched?"PARTIAL":"UNAVAILABLE";
  const returningSummary=summarizeReturningGuests({guests,returningGuestsStatus:coverageStatus,returningGuestsBasis:"COMPLETED_PRIOR_GUEST_ID_STAYS"});
  return{guests,historyEnriched,returningGuests:returningSummary.count,returningGuestsStatus:returningSummary.status};
}
