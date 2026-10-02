import {getCanonicalCloudbedsNationalities} from "@/server/cloudbeds-sync";
import type {NationalityReport} from "@/domain/nationality-report";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const currentDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

export type NationalityReportSource=Awaited<ReturnType<typeof getCanonicalCloudbedsNationalities>>;
export function buildNationalityReport(read:NationalityReportSource,generatedAt=new Date().toISOString()):NationalityReport{
  // Overview uses this exact canonical projection. Reports neither extracts
  // guest evidence nor repeats eligibility, deduplication or fallback rules.
  const context=read.data.guestCountriesRepresented;
  if(!context)throw new Error("Canonical current country context is unavailable.");
  const {totalGuests,representedGuests,unknownGuests,uniqueCountries,countries}=context;
  if(representedGuests+unknownGuests!==totalGuests||countries.reduce((sum,row)=>sum+row.count,0)!==representedGuests||uniqueCountries!==countries.length)throw new Error("Canonical country context does not reconcile.");
  const enumeratedGuests=read.data.diagnostics.candidates;
  const identity=read.data.countryContextGaps;
  const populationComplete=enumeratedGuests===totalGuests&&(identity?.identifiableGuests??enumeratedGuests)===totalGuests&&identity?.identitySourceConfirmed!==false;
  const limitations=[
    !populationComplete?`POPULATION PARTIAL · ${enumeratedGuests} of ${totalGuests} current guest positions enumerated; coverage withheld.`:null,
    identity?.identitySourceConfirmed===false?"Current roster membership could not be fully refreshed; confirmed identity is retained.":null,
    read.data.diagnostics.lookupFailures?"Some country evidence could not be refreshed; unresolved context is retained.":null,
    read.sync.freshness==="STALE"?"Last confirmed current-day source; latest refresh is incomplete.":null,
  ].filter(Boolean);
  return{
    metadata:{reportType:"NATIONALITY",property:{id:PROPERTY_ID,name:"Apapacho"},operatingDate:read.data.date,generatedAt,sourceTimestamp:read.data.asOf,sourceConfirmedAt:read.sync.syncedAt,sourceRevision:read.sync.revision,sourceStatus:limitations.length?"PARTIAL":"LIVE",populationCompleteness:populationComplete?"COMPLETE":"PARTIAL",enumeratedGuests,limitation:limitations.length?limitations.join(" "):null},
    summary:{totalGuests,representedGuests,unresolvedGuests:unknownGuests,coveragePct:populationComplete&&totalGuests>0?representedGuests/totalGuests*100:null,uniqueCountries},
    countries:countries.map(row=>({code:row.code,name:row.name,count:row.count,percentOfRepresented:row.count/representedGuests*100})),
  };
}
export async function getCurrentCountryContextSource(){
  let source=await getCanonicalCloudbedsNationalities();
  const upgraded=()=>!source.data.countryContextGaps||(source.data.countryContextGaps.rosterSource==="CANONICAL_DOB_ROSTER"&&source.data.countryContextGaps.populationAuthority==="DOB_CONTINUITY");
  if(source.data.date!==currentDate()||!upgraded())source=await getCanonicalCloudbedsNationalities(true);
  if(source.data.date!==currentDate())throw new Error("Current-day canonical country context is unavailable.");
  if(!upgraded())throw new Error("Current DOB-roster country context could not be refreshed.");
  return source;
}
export async function getNationalityReport(){
  return buildNationalityReport(await getCurrentCountryContextSource());
}
