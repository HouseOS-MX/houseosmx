import {readCanonicalDataMany} from "@/server/canonical-data";
import {readCloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {BIRTHDAY_HORIZON_DAYS,type CloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";

const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
/** Independent projections of existing canonical documents; no provider calls or writes. */
export async function readOverviewRetainedGuests(){
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const [dob,documents]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalDataMany<CloudbedsGuestIntelligence>(["guests-current-v5","guest-nationalities-current-v6"],propertyId)]);
 const snapshot=dob?.date===date?dob:null;
 const guests=documents.get("guests-current-v5"),nationality=documents.get("guest-nationalities-current-v6");
 const geo=nationality?.data.date===date?nationality:guests?.data.date===date?guests:null;
 if(!snapshot&&!geo)return null;
 const expectedGuests=snapshot?.roster.quality.expectedPopulation;
 const coverage=snapshot&&expectedGuests!==null&&expectedGuests!==undefined?calculateGuestDataCoverage({guests:snapshot.roster.guests,nationalities:geo?.data.nationalities??{countries:[],representedGuests:0,unknownGuests:expectedGuests,totalGuests:expectedGuests},expectedGuests,dobSourceAvailable:snapshot.roster.diagnostics.sourceObserved,serviceDate:date}):undefined;
 return {ok:true,date,retained:true,
  ...(snapshot?{guests:snapshot.roster.guests,birthdays:snapshot.birthdays.upcomingBirthdays.filter(g=>g.birthdayToday),upcomingBirthdays:snapshot.birthdays.upcomingBirthdays,birthdayHorizonDays:BIRTHDAY_HORIZON_DAYS,birthdayHorizonEnd:snapshot.horizonEnd,guestDataCoverage:coverage,dobSync:{status:snapshot.status,lastAttemptAt:snapshot.lastAttemptAt,lastConfirmedAt:snapshot.birthdays.confirmedAt,refreshMs:600000,message:snapshot.message}}:{}),
  ...(geo?{nationalities:geo.data.nationalities,nationalityTruth:geo.data.nationalityTruth,residenceCountries:geo.data.residenceCountries,residenceCountryTruth:geo.data.residenceCountryTruth,guestCountriesRepresented:geo.data.guestCountriesRepresented,nationalityConfirmedAt:geo.sync.syncedAt}:{}),
 };
}
