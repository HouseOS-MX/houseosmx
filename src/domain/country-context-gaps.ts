import type {NationalityReport} from "./nationality-report";

export type CountryContextSnapshot={totalGuests:number;representedGuests:number;unknownGuests:number;uniqueCountries:number;countries:Array<{code:string|null;name:string;count:number}>};
export type CountryContextGap={guestName:string;reservationID:string;checkIn:string|null;checkOut:string|null;nationality:"MISSING"|"UNAVAILABLE";residenceCountry:"MISSING"|"UNAVAILABLE";checkInActor:string;attribution:"CAPTURED_USER"|"CAPTURED_SYSTEM"|"HISTORY_NOT_CAPTURED"|"UNAVAILABLE"};
export type CountryContextGaps={ok:true;report:NationalityReport;context:CountryContextSnapshot&{fromExplicitNationality:number;fromResidenceFallback:number};detailStatus:"AVAILABLE"|"UNAVAILABLE";population?:{status:"COMPLETE"|"PARTIAL"|"UNAVAILABLE";identifiableGuests:number|null;expectedGuests:number;enumeratedGuests:number;limitation:string|null};countryContextCompleteness?:"COMPLETE"|"PARTIAL";identifiableUnresolved:number|null;shortfall:number|null;guests:CountryContextGap[];tracking:{status:"ACTIVE"|"UNAVAILABLE"}};
export const COUNTRY_CONTEXT_GAPS_OPEN="houseos:country-context-gaps-open";
export const COUNTRY_CONTEXT_CONFIRMED="houseos:country-context-confirmed";
export function openCountryContextGaps(context:CountryContextSnapshot){window.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_GAPS_OPEN,{detail:context}))}
export function reportCountryContext(report:NationalityReport):CountryContextSnapshot{
  return{totalGuests:report.summary.totalGuests,representedGuests:report.summary.representedGuests,unknownGuests:report.summary.unresolvedGuests,uniqueCountries:report.summary.uniqueCountries,countries:report.countries.map(({code,name,count})=>({code,name,count}))};
}
