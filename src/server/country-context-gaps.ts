import {buildNationalityReport,getCurrentCountryContextSource,type NationalityReportSource} from "./nationality-report";
import {getCloudbedsCheckInActors,readCloudbedsCheckInTracking,type CloudbedsCheckInActor} from "./cloudbeds-checkin-audit";
import type {CountryContextGaps} from "@/domain/country-context-gaps";

const safeActor=(actor:CloudbedsCheckInActor|undefined)=>{
  if(!actor)return{checkInActor:"Check-in attribution unavailable",attribution:"UNAVAILABLE" as const};
  if(actor.attribution==="HISTORY_NOT_CAPTURED")return{checkInActor:"History not captured",attribution:actor.attribution};
  // The existing directory can fall back to an email. This detail view allows names only.
  const name=actor.actorName;
  return{checkInActor:name&&!name.includes("@")?name:actor.attribution==="CAPTURED_SYSTEM"?"Cloudbeds system":`Cloudbeds user${actor.actorID&&!actor.actorID.includes("@")?` ${actor.actorID}`:""}`,attribution:actor.attribution};
};
export function buildCountryContextGaps(source:NationalityReportSource,actors:Record<string,CloudbedsCheckInActor>|null,tracking:{status:"ACTIVE"|"UNAVAILABLE"}):CountryContextGaps{
  const report=buildNationalityReport(source),context=source.data.guestCountriesRepresented,projection=source.data.countryContextGaps;
  const available=Boolean(projection&&projection.enumeratedGuests<=context.totalGuests&&projection.enumeratedGuests===source.data.diagnostics.candidates&&projection.representedGuests===context.representedGuests&&projection.guests.length<=context.unknownGuests);
  const guests=available?projection!.guests.map(guest=>({guestName:guest.guestName,reservationID:guest.reservationID,checkIn:guest.checkIn,checkOut:guest.checkOut,nationality:guest.nationality,residenceCountry:guest.residenceCountry,...safeActor(actors?.[guest.reservationID])})):[];
  const identities=projection?.identifiableGuests??projection?.enumeratedGuests??null;
  const population={status:!projection?"UNAVAILABLE" as const:projection.enumeratedGuests===context.totalGuests&&identities===context.totalGuests&&projection.identitySourceConfirmed!==false?"COMPLETE" as const:"PARTIAL" as const,identifiableGuests:identities,expectedGuests:context.totalGuests,enumeratedGuests:projection?.enumeratedGuests??0,limitation:projection&&projection.enumeratedGuests>context.totalGuests?"The retained roster contains more identities than the current aggregate; population reconciliation is incomplete.":projection?.identitySourceConfirmed===false?"Some retained roster membership could not be confirmed in the latest source read.":null};
  return{ok:true,report,context,population,countryContextCompleteness:context.unknownGuests?"PARTIAL":"COMPLETE",detailStatus:available?"AVAILABLE":"UNAVAILABLE",identifiableUnresolved:available?guests.length:null,shortfall:available?context.unknownGuests-guests.length:null,guests,tracking};
}
export async function getCountryContextGaps(){
  const source=await getCurrentCountryContextSource();
  const [actors,tracking]=await Promise.all([
    source.data.countryContextGaps?getCloudbedsCheckInActors(source.data.countryContextGaps.guests.map(guest=>guest.reservationID)).catch(()=>null):Promise.resolve(null),
    readCloudbedsCheckInTracking().catch(()=>({status:"UNAVAILABLE" as const})),
  ]);
  return buildCountryContextGaps(source,actors,tracking);
}
