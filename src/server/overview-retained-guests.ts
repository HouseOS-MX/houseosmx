import {readBirthdayDeskVerification} from '@/server/birthday-desk-verification';
import {projectBirthdayPresence,birthdayPresenceEvidence,type BirthdayPresenceEvidence} from '@/domain/birthday-presence';
import {readCanonicalDataMany} from "@/server/canonical-data";
import {readCloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {BIRTHDAY_HORIZON_DAYS,type CloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';

import {projectBookedBirthdays} from './booked-birthday-projection';
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
/** The same DOB authority and confirmation metadata back full and provider-free delivery. */
export function canonicalBirthdayProjection(snapshot:CloudbedsDobSnapshot,membership?:{data:CloudbedsTodaySnapshot;sync:{syncedAt:string}}|null,emptyTodayAsOf?:string){
 const birthdayPresence:BirthdayPresenceEvidence|undefined=membership?.data.property?.id===propertyId&&membership.data.date===snapshot.date?birthdayPresenceEvidence(membership.data,membership.sync.syncedAt):undefined;
 const check=snapshot.todayCheck;
 const verified=check?.date===snapshot.date&&check.scope==='VERIFIED_CURRENT_GUESTS'&&check.status!=='FAILED'&&
  !check.birthdays?.length&&membership?.data.date===snapshot.date&&membership.data.property?.id===propertyId?emptyTodayAsOf:undefined;
 const today=check?.date===snapshot.date?check.birthdays:undefined;
 const upcoming=check?.scope==='VERIFIED_CURRENT_GUESTS'?check.upcomingBirthdays??check.birthdays:today?[...today,...snapshot.birthdays.upcomingBirthdays.filter(g=>g.birthdayInDays!==0)]:snapshot.birthdays.upcomingBirthdays;
 return projectBirthdayPresence({date:snapshot.date,...(snapshot.roster.membershipObservedAt||snapshot.birthdays.membershipObservedAt?{bookedBirthdays:projectBookedBirthdays(snapshot)}:{}),birthdayPresence,birthdays:today??(Array.isArray(upcoming)?upcoming.filter(g=>g?.birthdayToday):[]),upcomingBirthdays:upcoming,birthdayHorizonDays:BIRTHDAY_HORIZON_DAYS,birthdayHorizonEnd:snapshot.horizonEnd,dobSync:{status:snapshot.status,lastAttemptAt:snapshot.lastAttemptAt,lastConfirmedAt:check?verified??check.confirmedAt:snapshot.birthdays.quality?snapshot.birthdays.confirmedAt:null,...(check?{todayCheck:{...(verified?{emptyTodayAsOf:verified}:{}),date:check.date,lastAttemptAt:check.lastAttemptAt,confirmedAt:check.confirmedAt,status:check.status,partialCoverage:check.partialCoverage,...(check.scope?{scope:check.scope}:{})},horizonConfirmedAt:snapshot.birthdays.confirmedAt}:{}),refreshMs:600000,message:snapshot.message,quality:{roster:snapshot.roster.quality,birthdays:snapshot.birthdays.quality}}});
}
/** Independent projections of existing canonical documents; no provider calls or writes. */
export async function readOverviewRetainedGuests(includeBirthdayVerification=false){
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const [dob,documents]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalDataMany<CloudbedsGuestIntelligence|CloudbedsTodaySnapshot>(["guests-current-v5","guest-nationalities-current-v6","pms-today"],propertyId)]);
 const snapshot=dob?.date===date?dob:null;
 const guests=documents.get("guests-current-v5") as {data:CloudbedsGuestIntelligence;sync:{syncedAt:string}}|undefined,nationality=documents.get("guest-nationalities-current-v6") as typeof guests;
 const today=documents.get('pms-today')?.data as CloudbedsTodaySnapshot|undefined;
 const geo=nationality?.data.date===date?nationality:guests?.data.date===date?guests:null;
 if(!snapshot&&!geo)return null;
 const dobProjection=projectCurrentDobCoverage(today?.date===date?today:null,snapshot,guests?.data.date===date?guests.data.guests:[],guests?.sync.syncedAt??null);
 const expectedGuests=dobProjection.coverage.expectedGuests;
 const coverage=snapshot?calculateGuestDataCoverage({guests:dobProjection.guests,guestCountriesRepresented:geo?.data.guestCountriesRepresented,nationalityTruth:geo?.data.nationalityTruth,residenceCountries:geo?.data.residenceCountries,nationalities:geo?.data.nationalities??{countries:[],representedGuests:0,unknownGuests:expectedGuests,totalGuests:expectedGuests},expectedGuests,serviceDate:date,dobCoverage:dobProjection.coverage}):undefined;
 return {ok:true,date,retained:true,
  ...(snapshot?{guests:snapshot.roster.guests,...(includeBirthdayVerification?{birthdayVerification:await readBirthdayDeskVerification(snapshot)}:{}),...canonicalBirthdayProjection(snapshot,documents.get('pms-today') as {data:CloudbedsTodaySnapshot;sync:{syncedAt:string}}|undefined,dobProjection.emptyTodayAsOf),guestDataCoverage:coverage}:{}),
  ...(geo?{nationalities:geo.data.nationalities,nationalityTruth:geo.data.nationalityTruth,residenceCountries:geo.data.residenceCountries,residenceCountryTruth:geo.data.residenceCountryTruth,guestCountriesRepresented:geo.data.guestCountriesRepresented,nationalityConfirmedAt:geo.sync.syncedAt}:{}),
 };
}
