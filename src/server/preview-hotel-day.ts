import {getSharedDocument} from "@/server/house-store";
import {previewGuestFixturesAllowed} from "@/server/preview-guest-fixtures";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CloudbedsGuestIntelligence,GuestSignal} from "@/server/cloudbeds-guest-intelligence";

export const HOTEL_DAY_SCOPE="preview-rehearsal:hotel-day";
export const hotelDayPhases=["OCCUPIED","DEPARTED","ARRIVAL","STALE","MISSING"] as const;
export type HotelDayPhase=typeof hotelDayPhases[number];
export type HotelDayConfig={enabled:boolean;runTag:string;phase:HotelDayPhase;startedAt:string;expiresAt:string};
const propertyId=()=>process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

export function validHotelDayConfig(value:unknown,mode:unknown,now=Date.now()):HotelDayConfig|null{
 if(!value||typeof value!=="object"||!mode||typeof mode!=="object")return null;
 const row=value as Partial<HotelDayConfig>,operating=mode as {mode?:string;propertyId?:string};
 if(operating.mode!=="DEVELOPMENT"||operating.propertyId!==propertyId()||row.enabled!==true||!row.runTag||!/^HOTEL-[A-Z0-9-]{1,24}$/.test(row.runTag)||!hotelDayPhases.includes(row.phase as HotelDayPhase))return null;
 const started=Date.parse(row.startedAt||""),expires=Date.parse(row.expiresAt||"");
 if(!Number.isFinite(started)||!Number.isFinite(expires)||started>now||expires<=now||expires-started>4*60*60_000||expires<=started)return null;
 return row as HotelDayConfig;
}

export async function hotelDayEnvironmentAllowed(){
 if(!previewGuestFixturesAllowed())return false;
 const mode=(await getSharedDocument("operating-mode"))?.state as {mode?:string;propertyId?:string}|undefined;
 return mode?.mode==="DEVELOPMENT"&&mode.propertyId===propertyId();
}

export async function readHotelDayConfig():Promise<HotelDayConfig|null>{
 if(!previewGuestFixturesAllowed())return null;
 const [config,mode]=await Promise.all([getSharedDocument(HOTEL_DAY_SCOPE),getSharedDocument("operating-mode")]);
 return validHotelDayConfig(config?.state,mode?.state);
}

/** Fixed fictional source facts exercise the ordinary PMS adapters and readiness gate. */
export function buildHotelDaySource(config:HotelDayConfig,at=new Date()){
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(at);
 const offset=(days:number)=>{const value=new Date(date+"T12:00:00Z");value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
 const asOf=new Date(at.getTime()-(config.phase==="STALE"?86_400_000:0)).toISOString();
 const unit=(bed:number)=>({roomID:`SYNTHETIC-${config.runTag}-24-${bed}`,roomName:`24 - bed ${bed}`});
 const stay=(kind:string,bed:number,status:string,checkIn:string,checkOut:string):CloudbedsStay=>({reservationID:`SYNTHETIC-${config.runTag}-${kind}`,guestName:`SYNTHETIC TEST · ${kind} · ${config.runTag}`,guestCount:1,guestCountEstimated:false,occupiedUnits:1,...unit(bed),assignedRooms:[unit(bed)],status,checkIn,checkOut,estimatedArrivalTime:kind==="ARRIVAL"?"14:00":null});
 const occupied=config.phase==="OCCUPIED",arrived=config.phase==="ARRIVAL";
 const departure=stay("DEPARTURE",1,occupied?"checked_in":"checked_out",offset(-2),date);
 const arrival=stay("ARRIVAL",1,arrived?"checked_in":"confirmed",date,offset(2));
 const birthday=stay("BIRTHDAY",2,"checked_in",offset(-1),offset(3));
 const inHouse=[birthday,...(occupied?[departure]:arrived?[arrival]:[])];
 const rooms=[1,2].map(bed=>({...unit(bed),roomTypeID:"SYNTHETIC-DORM",roomTypeName:"SYNTHETIC TEST dorm",isVirtual:false,dormRoomName:"24 - El Sunburn"}));
 const today:CloudbedsTodaySnapshot={ok:true,source:"SYNTHETIC_PREVIEW",rehearsal:{runTag:config.runTag,phase:config.phase},property:{id:propertyId(),name:"SYNTHETIC TEST · Apapacho rehearsal"},date,asOf,
  counts:{arrivals:1,departures:1,arrivalUnits:1,pendingArrivalUnits:arrived?0:1,departureUnits:1,pendingDepartureUnits:occupied?1:0,inHouseReservations:inHouse.length,inHouseGuests:inHouse.length,occupiedUnits:inHouse.length,availableUnits:2-inHouse.length,bookedUnits:2,configuredBedCapacity:2,liveRoomUnits:2,occupancyPct:inHouse.length*50,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:occupied||arrived?0:1,vacantDirtyUnits:occupied||arrived?0:1},
  arrivals:[arrival],departures:[departure],inHouse,rooms,housekeeping:rooms.map((room,index)=>({...room,roomOccupied:index===1||occupied||arrived,roomCondition:index===0&&!occupied&&!arrived?"dirty":"clean",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}))};
 const guests:GuestSignal[]=inHouse.map(row=>({reservationID:row.reservationID,guestID:row.reservationID+"-GUEST",guestName:row.guestName,birthDate:row.reservationID===birthday.reservationID?"1995-"+date.slice(5):null,checkIn:row.checkIn,checkOut:row.checkOut,status:row.status,birthdayToday:row.reservationID===birthday.reservationID,birthdayDate:row.reservationID===birthday.reservationID?date:null,birthdayInDays:row.reservationID===birthday.reservationID?0:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null}));
 const birthdays=guests.filter(row=>row.birthdayToday);
 const intelligence:CloudbedsGuestIntelligence={ok:true,date,asOf,source:"SYNTHETIC_PREVIEW",guestOriginBasis:"PROFILE_COUNTRY_WITH_NATIONALITY_FALLBACK",guests,birthdays,upcomingBirthdays:birthdays,birthdayHorizonDays:3,birthdayHorizonEnd:offset(3),returningGuests:null,returningGuestsStatus:"UNAVAILABLE",historyEnriched:0,arrivalOutstanding:null,currency:null,nationalities:{countries:[],representedGuests:0,unknownGuests:guests.length,totalGuests:guests.length},nationalityDiagnostics:{source:"canonical-fallback",candidates:guests.length,directNationalities:0,profileLookups:0,lookupFailures:0}};
 const sync={source:"SYNTHETIC_PREVIEW",scope:HOTEL_DAY_SCOPE,revision:0,syncedAt:asOf,serviceDate:date,freshness:config.phase==="STALE"?"STALE" as const:"LIVE" as const,ageMs:config.phase==="STALE"?86_400_000:0,attempts:0};
 return{today,guests:intelligence,sync};
}

export async function readHotelDaySource(){
 const config=await readHotelDayConfig();
 if(!config)return null;
 if(config.phase==="MISSING")throw new Error("SYNTHETIC TEST: required hotel-day sources are deliberately unavailable.");
 return buildHotelDaySource(config);
}
