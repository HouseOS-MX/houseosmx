import {readSharedDocumentFieldsMany,type SharedDocument} from '@/server/house-store';
import {nationalityHistoryDates,type CountryDistribution,type NationalityHistoryDay,type NationalityHistoryReport} from '@/domain/nationality-history';
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export const NATIONALITY_HISTORY_FIELDS=['version','date','generatedAt','refreshedAt','data.today.property.id','data.guests.date','data.guests.nationalities','data.guests.guestCountriesRepresented'] as const;
const record=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const clock=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=Date.now()?v:null;
function distribution(value:unknown):CountryDistribution|null{
 const row=record(value);if(!row||!count(row.totalGuests)||!count(row.representedGuests)||!count(row.unknownGuests)||!Array.isArray(row.countries)||row.representedGuests+row.unknownGuests!==row.totalGuests)return null;
 const countries:CountryDistribution['countries']=[],seen=new Set<string>();
 for(const raw of row.countries){const c=record(raw);if(!c||!(c.code===null||typeof c.code==='string'&&/^[A-Z]{2}$/.test(c.code))||typeof c.name!=='string'||!c.name.trim()||c.name.length>120||!count(c.count)||!c.count)return null;const key=String(c.code??c.name);if(seen.has(key))return null;seen.add(key);countries.push({code:c.code as string|null,name:c.name,count:c.count});}
 if(countries.reduce((sum,c)=>sum+c.count,0)!==row.representedGuests)return null;
 if(row.uniqueCountries!==undefined&&row.uniqueCountries!==countries.length)return null;
 return{totalGuests:row.totalGuests,representedGuests:row.representedGuests,unknownGuests:row.unknownGuests,countries};
}
export function buildNationalityHistoryDay(date:string,document:SharedDocument|null):NationalityHistoryDay{
 const empty:NationalityHistoryDay={date,status:document?'UNAVAILABLE':'MISSING',revision:document?.revision??null,briefGeneratedAt:null,briefRefreshedAt:null,nationality:null,represented:null,fromExplicitNationality:null,fromResidenceFallback:null,limitation:document?'Saved country aggregates unavailable or inconsistent.':'No saved Daily House Brief for this date.'};
 if(!document)return empty;
 if(document.scope!=='daily-house-brief:'+date||!Number.isSafeInteger(document.revision)||document.revision<1)return empty;
 const s=record(document.state);if(!s||s.version!==1||s.date!==date||s['data.guests.date']!==date||s['data.today.property.id']!==PROPERTY_ID)return empty;
 const generatedAt=clock(s.generatedAt),refreshedAt=clock(s.refreshedAt);if(!generatedAt||!refreshedAt)return empty;
 let nationality=distribution(s['data.guests.nationalities']),represented=distribution(s['data.guests.guestCountriesRepresented']);const raw=record(s['data.guests.guestCountriesRepresented']);
 const legacyCountry=s['data.guests.guestCountriesRepresented']==null?nationality:null;
 const contributionsValid=raw&&count(raw.fromExplicitNationality)&&count(raw.fromResidenceFallback)&&raw.fromExplicitNationality+raw.fromResidenceFallback===represented?.representedGuests;
 if(!contributionsValid){represented=null;nationality=null;}
 if(nationality&&represented&&(nationality.totalGuests!==represented.totalGuests||nationality.representedGuests!==raw!.fromExplicitNationality))return {...empty,briefGeneratedAt:generatedAt,briefRefreshedAt:refreshedAt};
 if(nationality&&represented&&nationality.countries.some(row=>row.count>(represented!.countries.find(other=>(row.code??row.name)===(other.code??other.name))?.count??0)))return {...empty,briefGeneratedAt:generatedAt,briefRefreshedAt:refreshedAt};
 const partial=!nationality||!represented||nationality.unknownGuests>0||represented.unknownGuests>0;
 return{date,status:!nationality&&!represented&&!legacyCountry?'UNAVAILABLE':partial?'PARTIAL':'AVAILABLE',revision:document.revision,briefGeneratedAt:generatedAt,briefRefreshedAt:refreshedAt,nationality,represented,...(legacyCountry?{legacyCountry}:{}),fromExplicitNationality:represented?raw!.fromExplicitNationality as number:null,fromResidenceFallback:represented?raw!.fromResidenceFallback as number:null,limitation:legacyCountry?'Legacy country aggregate; nationality versus residence basis was not recorded. Saved brief timestamps are not original country-evidence confirmation times.':partial?'Unknown or unavailable entries are not inferred. Saved brief timestamps are not original country-evidence confirmation times.':'Saved brief timestamps are not original country-evidence confirmation times.'};
}
export async function getNationalityHistoryReport(startDate:string,endDate:string,today:string):Promise<NationalityHistoryReport>{
 const dates=nationalityHistoryDates(startDate,endDate,today),documents=new Map<string,SharedDocument>();
 for(let offset=0;offset<dates.length;offset+=80){const batch=await readSharedDocumentFieldsMany(dates.slice(offset,offset+80).map(date=>'daily-house-brief:'+date),NATIONALITY_HISTORY_FIELDS);for(const[scope,row]of batch)documents.set(scope,row);}
 return{kind:'DAILY_BRIEF_HISTORY',metadata:{property:{id:PROPERTY_ID,name:'Apapacho'},startDate,endDate,generatedAt:new Date().toISOString(),source:'SAVED_DAILY_HOUSE_BRIEFS',distinctGuests:null},days:dates.map(date=>buildNationalityHistoryDay(date,documents.get('daily-house-brief:'+date)??null))};
}
