import {summarizeGuestNationalities} from "@/server/cloudbeds-guest-intelligence";
import type {CanonicalNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import {readCurrentNationalityThreeS} from "@/server/nationality-three-s";
import type {NationalityReport} from "@/domain/nationality-report";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const currentDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

export function buildNationalityReport(read:CanonicalNationalityPopulation,generatedAt=new Date().toISOString()):NationalityReport{
  if(read.guests.length!==Math.max(0,Math.round(read.population.expectedGuests)))throw new Error("Canonical nationality population does not reconcile.");
  // The canonical reader has already checked eligibility, deduplicated identities,
  // resolved explicit evidence, and retained unknown population positions.
  const accepted=read.guests.filter(guest=>guest.guestReference.startsWith("guest:")&&guest.nationality.state==="KNOWN"&&guest.nationality.value!==null);
  const distribution=summarizeGuestNationalities(accepted.map(guest=>({nationalityCode:guest.nationality.value!.code,nationalityName:guest.nationality.value!.name})));
  const totalGuests=read.guests.length,knownNationality=distribution.representedGuests;
  const populationComplete=read.currentEnumerated===Math.max(0,Math.round(read.population.expectedGuests));
  const incomplete=read.guests.filter(guest=>!guest.guestReference.startsWith("guest:")||guest.nationality.state==="INCOMPLETE").length;
  const conflicts=read.nationalityTruth.CONFLICT;
  const limitations=[
    !populationComplete?`POPULATION PARTIAL · ${read.currentEnumerated} of ${totalGuests} current guest positions enumerated; coverage withheld.`:null,
    incomplete?`${incomplete} guest position${incomplete===1?"":"s"} lack complete identity or nationality evidence.`:null,
    conflicts?`${conflicts} conflicting nationality record${conflicts===1?"":"s"} remain unresolved.`:null,
    read.population.freshness==="STALE"?"Last confirmed current-day source; latest refresh is incomplete.":null,
  ].filter(Boolean);
  return{
    metadata:{reportType:"NATIONALITY",property:{id:PROPERTY_ID,name:"Apapacho"},operatingDate:read.population.date,generatedAt,sourceTimestamp:read.population.asOf,sourceStatus:populationComplete&&!incomplete&&!conflicts&&read.population.freshness==="LIVE"?"LIVE":"PARTIAL",populationCompleteness:populationComplete?"COMPLETE":"PARTIAL",limitation:limitations.length?limitations.join(" "):null},
    summary:{totalGuests,knownNationality,unresolvedNationality:totalGuests-knownNationality,coveragePct:populationComplete&&totalGuests>0?knownNationality/totalGuests*100:null,uniqueNationalities:distribution.countries.length},
    nationalities:distribution.countries.map(row=>({...row,percentOfKnown:row.count/knownNationality*100})),
  };
}
export async function getNationalityReport(){
  let {population}=await readCurrentNationalityThreeS();
  if(population.population.date!==currentDate())({population}=await readCurrentNationalityThreeS(true));
  if(population.population.date!==currentDate())throw new Error("Current-day canonical nationality population is unavailable.");
  return buildNationalityReport(population);
}
