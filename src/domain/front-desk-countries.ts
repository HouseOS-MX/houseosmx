import type {WorldGuestMapSummary} from '@/components/WorldGuestMap';
import type {StaffSection} from './staff-overview';

/** Allowlisted aggregate from the existing Guest Intelligence response, never guest identities. */
export type FrontDeskCountrySnapshot={date:string;retained?:boolean;nationalityConfirmedAt:string;guestCountriesRepresented:WorldGuestMapSummary};
export function frontDeskCountrySnapshot(value:{ok?:boolean;date?:string;nationalityConfirmedAt?:string;guestCountriesRepresented?:WorldGuestMapSummary},retained=false):FrontDeskCountrySnapshot|null{
 const s=value.guestCountriesRepresented;
 if(!value.ok||!value.date||!value.nationalityConfirmedAt||!Number.isFinite(Date.parse(value.nationalityConfirmedAt))||!s||!Array.isArray(s.countries))return null;
 const counts=[s.totalGuests,s.representedGuests,s.unknownGuests,s.uniqueCountries,...s.countries.map(c=>c.count)];
 if(counts.some(n=>!Number.isInteger(n)||n<0)||s.countries.some(c=>typeof c.name!=='string'||c.code!==null&&typeof c.code!=='string')||s.countries.reduce((n,c)=>n+c.count,0)!==s.representedGuests||s.representedGuests+s.unknownGuests!==s.totalGuests)return null;
 return {date:value.date,retained,nationalityConfirmedAt:value.nationalityConfirmedAt,guestCountriesRepresented:{countries:s.countries.map(({code,name,count})=>({code,name,count})),totalGuests:s.totalGuests,representedGuests:s.representedGuests,unknownGuests:s.unknownGuests,uniqueCountries:s.uniqueCountries}};
}
export function newerFrontDeskCountries(current:FrontDeskCountrySnapshot|null,incoming:FrontDeskCountrySnapshot){
 if(current?.date===incoming.date&&(Date.parse(current.nationalityConfirmedAt)>Date.parse(incoming.nationalityConfirmedAt)||current.nationalityConfirmedAt===incoming.nationalityConfirmedAt&&!current.retained&&incoming.retained))return current;
 return incoming;
}
/** Same two-minute country authority as Overview; birthday confirmation is deliberately irrelevant. */
export function frontDeskCountries(snapshot:FrontDeskCountrySnapshot|null,date:string,now:number,failed=false):StaffSection<WorldGuestMapSummary>{
 const age=now-Date.parse(snapshot?.nationalityConfirmedAt??'');
 if(!snapshot||snapshot.date!==date||!Number.isFinite(age)||age<0)return{state:'UNAVAILABLE',data:null,asOf:null,source:'Canonical represented-country aggregates',date};
 return{state:failed||snapshot.retained||age>120_000?'LAST_CONFIRMED':'CURRENT',data:snapshot.guestCountriesRepresented,asOf:snapshot.nationalityConfirmedAt,source:'Canonical represented-country aggregates',date};
}
