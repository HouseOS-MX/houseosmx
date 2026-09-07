import type {CloudbedsGuestIntelligence,GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {getSharedDocument} from "@/server/house-store";
const REF="ibpervapzxpkpxhuownv";
export function previewGuestFixturesAllowed(env:Readonly<Record<string,string|undefined>>=process.env){
 return env.VERCEL_ENV==="preview"&&env.HOUSEOS_PREVIEW_ISOLATED==="true"&&env.HOUSEOS_PREVIEW_SUPABASE_REF===REF&&(env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL)==="https://"+REF+".supabase.co";
}
export async function readPreviewGuestFixture():Promise<CloudbedsGuestIntelligence|null>{
 if(!previewGuestFixturesAllowed())return null;
 const mode=(await getSharedDocument("operating-mode"))?.state as {mode?:string;propertyId?:string}|undefined;
 if(mode?.mode!=="DEVELOPMENT"||mode.propertyId!==(process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))return null;
 const doc=await getSharedDocument("preview-rehearsal:guest-moments");
 const config=doc?.state as {enabled?:boolean;expiresAt?:string;runTag?:string}|undefined;
 if(config?.enabled!==true||!config.expiresAt||Date.parse(config.expiresAt)<=Date.now()||!Number.isFinite(Date.parse(config.expiresAt)))return null;
 if(config.runTag!==undefined&&!/^[A-Z0-9-]{1,32}$/.test(config.runTag))return null;
 const suffix=config.runTag?"-"+config.runTag:"";
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const offset=(days:number)=>{const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
 const guests:GuestSignal[]=["DELIVERY","PRIVACY"].map(kind=>({reservationID:"AUDIT-SYNTHETIC-"+kind+suffix,guestID:"AUDIT-GUEST-"+kind+suffix,guestName:"SYNTHETIC TEST · "+kind+(config.runTag?" · "+config.runTag:""),birthDate:null,checkIn:offset(-2),checkOut:offset(2),status:"checked_in",birthdayToday:true,birthdayDate:date,birthdayInDays:0,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null}));
 return{ok:true,date,asOf:new Date().toISOString(),source:"SYNTHETIC_PREVIEW",guestOriginBasis:"PROFILE_COUNTRY_WITH_NATIONALITY_FALLBACK",guests,birthdays:guests,upcomingBirthdays:guests,birthdayHorizonDays:3,birthdayHorizonEnd:offset(3),returningGuests:null,returningGuestsStatus:"UNAVAILABLE",historyEnriched:0,arrivalOutstanding:null,currency:null,nationalities:{countries:[],representedGuests:0,unknownGuests:2,totalGuests:2},nationalityDiagnostics:{source:"canonical-fallback",candidates:2,directNationalities:0,profileLookups:0,lookupFailures:0}};
}
