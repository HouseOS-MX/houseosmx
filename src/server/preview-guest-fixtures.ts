import {getSharedDocument} from "@/server/house-store";
import type {BirthdayHorizonResult} from "@/server/cloudbeds-birthday-horizon";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CloudbedsGuestIntelligence,GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const ISOLATED_REF="ibpervapzxpkpxhuownv";
export const PREVIEW_GUEST_SCOPE="preview-rehearsal:guest-intelligence";
const PROPERTY_ID=()=>process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const RUN_TAG=/^PR65-[A-Z0-9-]{1,20}$/;

export type PreviewGuestFixtureConfig={
 enabled:true;
 runTag:string;
 operatingDate:string;
 birthdaySource:"READY"|"FAIL";
 cleaningTurnover?:true;
 currentDayScenario?:"IN_HOUSE"|"CHECKED_OUT"|"REOCCUPIED"|"STAYOVER";
 timestampVolume?:true;
 lodgingClearance?:true;
 frontDeskSource?:"READY"|"RATE_LIMITED"|"UNAVAILABLE";
 startedAt:string;
 expiresAt:string;
};

export function previewGuestFixturesAllowed(env:Readonly<Record<string,string|undefined>>=process.env){
 if(env.VERCEL_ENV==="production")return false;
 return env.VERCEL_ENV==="preview"&&
  env.HOUSEOS_PREVIEW_SYNTHETIC_GUESTS==="true"&&
  env.HOUSEOS_PREVIEW_ISOLATED==="true"&&
  env.HOUSEOS_PREVIEW_SUPABASE_REF===ISOLATED_REF&&
  (env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL)===`https://${ISOLATED_REF}.supabase.co`;
}

export function validPreviewGuestConfig(value:unknown,mode:unknown,at=Date.now()):PreviewGuestFixtureConfig|null{
 if(!value||typeof value!=="object"||!mode||typeof mode!=="object")return null;
 const row=value as Partial<PreviewGuestFixtureConfig>,operating=mode as {mode?:string;propertyId?:string};
 const started=Date.parse(row.startedAt||""),expires=Date.parse(row.expiresAt||"");
 if(operating.mode!=="DEVELOPMENT"||operating.propertyId!==PROPERTY_ID()||row.enabled!==true)return null;
 if(!row.runTag||!RUN_TAG.test(row.runTag)||!row.operatingDate||!DATE.test(row.operatingDate))return null;
 if(row.frontDeskSource!==undefined&&!["READY","RATE_LIMITED","UNAVAILABLE"].includes(row.frontDeskSource))return null;
 if(row.currentDayScenario!==undefined&&!["IN_HOUSE","CHECKED_OUT","REOCCUPIED","STAYOVER"].includes(row.currentDayScenario))return null;
 if(row.birthdaySource!=="READY"&&row.birthdaySource!=="FAIL")return null;
 if(!Number.isFinite(started)||!Number.isFinite(expires)||started>at||expires<=at||expires<=started||expires-started>4*60*60_000)return null;
 return row as PreviewGuestFixtureConfig;
}

export async function readPreviewGuestConfig(){
 if(!previewGuestFixturesAllowed())return null;
 const [config,mode]=await Promise.all([getSharedDocument(PREVIEW_GUEST_SCOPE),getSharedDocument("operating-mode")]);
 return validPreviewGuestConfig(config?.state,mode?.state);
}

const addDays=(date:string,days:number)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};

export function buildPreviewGuestSource(config:PreviewGuestFixtureConfig,at=new Date()){
 const date=config.operatingDate,asOf=at.toISOString(),suffix=config.runTag;
 const guest=(kind:"TODAY"|"TOMORROW"|"NONELIGIBLE",birthdayInDays:number|null):GuestSignal=>{
  const birthdayDate=birthdayInDays===null?null:addDays(date,birthdayInDays);
  return{
   reservationID:`SYNTHETIC-PR65-RESERVATION-${kind}-${suffix}`,
   guestID:`SYNTHETIC-PR65-GUEST-${kind}-${suffix}`,
   guestName:`SYNTHETIC TEST · BIRTHDAY ${kind} · ${suffix}`,
   birthDate:birthdayDate?`1990-${birthdayDate.slice(5)}`:null,
   checkIn:addDays(date,-2),checkOut:addDays(date,3),status:"checked_in",
   birthdayToday:birthdayInDays===0,birthdayDate,birthdayInDays,
   balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null,
  };
 };
 const guests=[
  {...guest("TODAY",0),nationalityCode:"MX",nationalityName:"Mexico"},
  guest("TOMORROW",1),
  guest("NONELIGIBLE",null),
 ];
 const upcomingBirthdays=guests.filter(row=>row.birthdayInDays!==null);
 const intelligence:CloudbedsGuestIntelligence={
  ok:true,date,asOf,source:"SYNTHETIC_PREVIEW",guestNationalityBasis:"EXPLICIT_NATIONALITY_FIELDS_ONLY",residenceCountryBasis:"PROFILE_COUNTRY_FIELDS_ONLY",
  guests,birthdays:upcomingBirthdays.filter(row=>row.birthdayToday),upcomingBirthdays,birthdayHorizonDays:3,birthdayHorizonEnd:addDays(date,2),
  returningGuests:null,returningGuestsStatus:"UNAVAILABLE",historyEnriched:0,arrivalOutstanding:null,currency:null,
  nationalities:{countries:[{code:"MX",name:"Mexico",count:1}],representedGuests:1,unknownGuests:2,totalGuests:guests.length},
  residenceCountries:{countries:[{code:"US",name:"United States",count:1},{code:"DE",name:"Germany",count:1}],representedGuests:2,unknownGuests:1,totalGuests:guests.length},
  guestCountriesRepresented:{countries:[{code:"DE",name:"Germany",count:1},{code:"MX",name:"Mexico",count:1}],representedGuests:2,unknownGuests:1,totalGuests:guests.length,uniqueCountries:2,fromExplicitNationality:1,fromResidenceFallback:1},
  nationalityTruth:{KNOWN:1,UNKNOWN:2,CONFLICT:0,INCOMPLETE:0,total:guests.length},
  residenceCountryTruth:{KNOWN:2,UNKNOWN:1,CONFLICT:0,INCOMPLETE:0,total:guests.length},
  nationalityDiagnostics:{source:"canonical-fallback",candidates:guests.length,directNationalities:1,profileLookups:0,lookupFailures:0},
 };
 const inHouse=intelligence.guests.map(row=>({reservationID:row.reservationID,guestName:row.guestName,guestCount:1,guestCountEstimated:false,occupiedUnits:0,roomID:null,roomName:null,assignedRooms:[],status:row.status,checkIn:row.checkIn,checkOut:row.checkOut,estimatedArrivalTime:null}));
 const today:CloudbedsTodaySnapshot={
  ok:true,source:"SYNTHETIC_PREVIEW",property:{id:PROPERTY_ID(),name:"SYNTHETIC TEST · isolated Preview"},date,asOf,
  counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:guests.length,inHouseGuests:guests.length,occupiedUnits:0,availableUnits:0,bookedUnits:0,configuredBedCapacity:0,liveRoomUnits:0,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:false,dirtyUnits:0,vacantDirtyUnits:0},
  arrivals:[],departures:[],inHouse,rooms:[],housekeeping:[],
 };
 const sync={source:"SYNTHETIC_PREVIEW",scope:PREVIEW_GUEST_SCOPE,revision:0,syncedAt:asOf,serviceDate:date,freshness:"LIVE" as const,ageMs:0,attempts:0};
 if(config.lodgingClearance===true){today.arrivals=[{reservationID:'SYNTHETIC-PR78-CANCELLED-INVENTORY',guestName:'SYNTHETIC PR78 cancelled inventory case',guestCount:1,guestCountEstimated:false,occupiedUnits:0,roomID:null,roomName:null,assignedRooms:[],status:'cancelled',checkIn:date,checkOut:addDays(date,1),estimatedArrivalTime:null}];}
 if(config.timestampVolume===true){
  today.departures=Array.from({length:20},(_,index)=>{const unit={roomID:`SYNTHETIC-PR78-VOLUME-UNIT-${index}`,roomName:`${String(index+1).padStart(2,'0')} - SYNTHETIC PR78 turnover`};return{reservationID:`SYNTHETIC-PR78-VOLUME-DEPARTURE-${index}`,guestName:`SYNTHETIC PR78 departed guest ${index}`,guestCount:1,guestCountEstimated:false,occupiedUnits:1,...unit,assignedRooms:[unit],status:'checked_out',checkIn:addDays(date,-1),checkOut:date,estimatedArrivalTime:null}});
  today.rooms=today.departures.map(row=>({...row.assignedRooms[0],roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}));
  today.housekeeping=today.departures.map(row=>({...row.assignedRooms[0],roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:'dirty',roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}));
  Object.assign(today.counts,{departures:20,departureUnits:20,housekeepingAvailable:true,dirtyUnits:20,vacantDirtyUnits:20,liveRoomUnits:20});
 }
 if(config.cleaningTurnover===true||config.currentDayScenario){
  const unit={roomID:`SYNTHETIC-P0-UNIT-${suffix}`,roomName:"01 - SYNTHETIC P0 evidence turnover"};
  today.departures=[{reservationID:`SYNTHETIC-P0-DEPARTURE-${suffix}`,guestName:"SYNTHETIC P0 departed guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,...unit,assignedRooms:[unit],status:"checked_out",checkIn:addDays(date,-1),checkOut:date,estimatedArrivalTime:null}];
  today.rooms=[{...unit,roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}];
  today.housekeeping=[{...unit,roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}];
  Object.assign(today.counts,{departures:1,departureUnits:1,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1,liveRoomUnits:1});
  const scenario=config.currentDayScenario;
  if(scenario&&scenario!=="CHECKED_OUT"){
   const occupant={...today.departures[0],status:"checked_in",checkOut:scenario==="IN_HOUSE"?date:addDays(date,2),checkIn:addDays(date,-3),reservationID:scenario==="REOCCUPIED"?`SYNTHETIC-PR80-NEW-OCCUPANT-${suffix}`:today.departures[0].reservationID};
   today.inHouse.push(occupant);today.housekeeping[0].roomOccupied=true;
   Object.assign(today.counts,{occupiedUnits:1,vacantDirtyUnits:0,inHouseReservations:today.inHouse.length,inHouseGuests:today.inHouse.length});
   if(scenario==="IN_HOUSE"){today.departures[0].status="checked_in";today.counts.pendingDepartureUnits=1;}
   if(scenario==="STAYOVER"){today.departures=[];today.counts.departures=0;today.counts.departureUnits=0;}
  }
 }
 return{intelligence,today,sync};
}

export async function readPreviewGuestSource(){const config=await readPreviewGuestConfig();return config?buildPreviewGuestSource(config):null;}

export async function readPreviewBirthdayHorizon(date:string):Promise<BirthdayHorizonResult|null>{
 const config=await readPreviewGuestConfig();if(!config)return null;
 if(config.operatingDate!==date)throw new Error("Synthetic birthday source date does not match the requested operating date.");
 if(config.birthdaySource==="FAIL")throw new Error("SYNTHETIC TEST: required birthday evaluation is unavailable.");
 const source=buildPreviewGuestSource(config);
 return{guests:source.intelligence.guests,upcomingBirthdays:source.intelligence.upcomingBirthdays,diagnostics:{candidates:3,profileLookups:0,profileSuccesses:0,datesFound:2,lookupFailures:0,sourceObserved:true}};
}
