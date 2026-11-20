import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {permissionDenied,userHasPermissionResolved} from '@/server/access-control';
import {readCanonicalDataMany} from '@/server/canonical-data';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {dobPopulationFromToday} from '@/server/cloudbeds-dob-population';
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {getCloudbedsCurrentRosterAudit} from '@/server/cloudbeds-inhouse-guest-roster';
import {captureClosedGuestPopulation,CLOSED_GUEST_CAPTURE} from '@/server/bar-closed-guest-capture';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:Request){
 const user=await sessionUser((await cookies()).get('houseos_session')?.value);
 if(!user)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{'cache-control':'no-store'}});
 if(user.role!=='Owner'||!await userHasPermissionResolved(user,'GUEST_VIEW'))return permissionDenied('GUEST_VIEW');
 const url=new URL(request.url),mode=url.searchParams.get('mode');
 if(mode!==null){
  const headers={'cache-control':'no-store'};
  if(mode!==CLOSED_GUEST_CAPTURE.mode||[...url.searchParams.keys()].length!==1)return Response.json({ok:false,error:'Unknown diagnostic mode or scope.'},{status:400,headers});
  if(!user.active||!await userHasPermissionResolved(user,'GUEST_VIEW',CLOSED_GUEST_CAPTURE.propertyId)||(process.env.CLOUDBEDS_PROPERTY_ID||CLOSED_GUEST_CAPTURE.propertyId)!==CLOSED_GUEST_CAPTURE.propertyId)return permissionDenied('GUEST_VIEW');
  // Prepared source only. Never serve the diagnostic through public Production
  // aliases; Control must verify protection/identity of the unique build first.
  const uniqueHost=process.env.VERCEL_URL;
  if(process.env.VERCEL!=='1'||!uniqueHost||!uniqueHost.endsWith('.vercel.app')||url.hostname!==uniqueHost||url.hostname==='houseosmx.vercel.app'||url.hostname===process.env.VERCEL_PROJECT_PRODUCTION_URL)return Response.json({ok:false,error:'Diagnostic requires the reviewed protected deployment’s unique URL.'},{status:403,headers});
  const capture=await captureClosedGuestPopulation();
  return Response.json(capture,{status:capture.ok?200:502,headers});
 }
 try{
  const propertyID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
  const document=(await readCanonicalDataMany<CloudbedsTodaySnapshot>(['pms-today'],propertyID)).get('pms-today');
  const today=document?.data,population=dobPopulationFromToday(today);
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  if(!today||today.date!==date||!population?.authoritative||!document||!Number.isFinite(document.sync.ageMs)||document.sync.ageMs>5*60_000)throw new Error('A fresh authoritative current PMS population is required for the roster audit.');
  const projection=await readCurrentDobCoverage(date);
  if(projection.coverage.populationAsOf!==population.asOf)throw new Error('Current population changed while selecting roster audit gaps. Retry the read.');
  const gaps=population.stays.map(stay=>({reservationID:stay.reservationID,pmsGuests:stay.guestCount,identifiedGuests:projection.guests.filter(guest=>guest.reservationID===stay.reservationID).length})).filter(gap=>gap.identifiedGuests<gap.pmsGuests);
  const audit=await getCloudbedsCurrentRosterAudit(gaps);
  return Response.json({...audit,population:{date,pmsAsOf:population.asOf,pmsGuests:population.expectedGuests,identifiedGuests:projection.guests.length,missingIdentities:projection.coverage.profileMissing}},{headers:{'cache-control':'no-store'}});
 }catch{
  return Response.json({ok:false,error:'Current roster source audit unavailable. No roster or operational data was changed.'},{status:502,headers:{'cache-control':'no-store'}});
 }
}
