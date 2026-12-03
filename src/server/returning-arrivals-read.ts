import {readSharedDocumentFields,readSharedDocumentFieldsMany} from '@/server/house-store';
import {projectReturningArrivals} from '@/domain/returning-arrivals';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsGuestIntelligence} from '@/server/cloudbeds-guest-intelligence';

const PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const fields=['schemaVersion','domain','source','propertyId','serviceDate','syncedAt','data.date','data.asOf','data.source','data.property','data.counts','data.arrivals','data.inHouse','data.guests','data.returningGuestsBasis','data.returningHistoryPropertyID'] as const;
/** Saved-only projection: no provider, refresh, history lookup, write or Brief publication. */
export async function readReturningArrivals(day:string){
 const scope=(domain:string)=>`canonical:${PROPERTY}:${domain}`;
 const [sources,brief]=await Promise.all([
  readSharedDocumentFieldsMany([scope('pms-today'),scope('guests-current-v5')],fields),
  readSharedDocumentFields(`published-daily-house-brief:${day}`,['version','date','briefTime','generatedAt','data.guests.returningArrivalsBaseline']),
 ]);
 const envelope=(domain:string)=>{
  const document=sources.get(scope(domain)),s=document?.state as Record<string,unknown>|undefined;
  if(!document||document.scope!==scope(domain)||!Number.isSafeInteger(document.revision)||document.revision<1||s?.schemaVersion!==1||s.domain!==domain||s.propertyId!==PROPERTY||s.serviceDate!==day||s.source!=='CLOUDBEDS_PMS'||s['data.date']!==day||s.syncedAt!==s['data.asOf'])return null;
  return s;
 };
 const p=envelope('pms-today'),g=envelope('guests-current-v5');
 if(!p)throw new Error('Current saved arrival membership is unavailable.');
 const today={date:p['data.date'],asOf:p['data.asOf'],property:p['data.property'],counts:p['data.counts'],arrivals:p['data.arrivals'],inHouse:p['data.inHouse']} as CloudbedsTodaySnapshot;
 const guests=g?{date:g['data.date'],asOf:g['data.asOf'],source:g['data.source'],guests:g['data.guests'],returningGuestsBasis:g['data.returningGuestsBasis'],returningHistoryPropertyID:g['data.returningHistoryPropertyID']} as CloudbedsGuestIntelligence:null;
 const b=brief?.state as Record<string,unknown>|undefined;
 const matchingBrief=brief?.scope===`published-daily-house-brief:${day}`&&Number.isSafeInteger(brief.revision)&&brief.revision>0&&b?.version===1&&b.date===day&&b.briefTime==='07:00';
 return projectReturningArrivals({date:day,propertyId:PROPERTY,today,guests,baseline:matchingBrief?b!['data.guests.returningArrivalsBaseline']:null,publishedAt:matchingBrief&&typeof b!.generatedAt==='string'?b!.generatedAt:null});
}
