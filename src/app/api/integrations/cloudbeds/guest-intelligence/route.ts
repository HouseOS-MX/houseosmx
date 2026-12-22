import {readBirthdayDeskVerification} from '@/server/birthday-desk-verification';
import {readScheduledOperationalReceipt} from '@/server/scheduled-operational-status';
import type {refreshScheduledGuestControls} from '@/server/scheduled-guest-controls';
import {isDrinkCounterCountryRequest} from "@/config/access/drink-counter";
import {withBirthdayReadiness} from '@/server/house-preflights';
import {canonicalBirthdayProjection,readOverviewRetainedGuests} from "@/server/overview-retained-guests";
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {dobGuestKey} from "@/server/cloudbeds-dob";
import {DOB_REFRESH_MS,getCloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {getBirthdayPartyContexts,getCloudbedsTravelPartySummary} from "@/server/cloudbeds-travel-party";
import {calculateGuestDataCoverage} from "@/server/guest-data-completeness-control";
import {previewGuestFixturesAllowed} from "@/server/preview-guest-fixtures";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';

export const runtime="nodejs";
 export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(request:Request){
 const store=await cookies();
 const user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  const canViewGuests=await userHasPermissionResolved(user,"GUEST_VIEW");
 const canViewBirthdayContext=canViewGuests&&await userHasPermissionResolved(user,"GUEST_MOMENTS_VIEW");
 const canViewPreviewAsBar=previewGuestFixturesAllowed()&&await userHasPermissionResolved(user,"BAR_VIEW");
 const canViewGameContext=!canViewGuests&&!canViewPreviewAsBar&&isDrinkCounterCountryRequest(request)&&await userHasPermissionResolved(user,"BAR_GAME_VIEW");
 if(!canViewGuests&&!canViewPreviewAsBar&&!canViewGameContext)return permissionDenied("GUEST_VIEW");
 try{
  if(request&&new URL(request.url).searchParams.get("view")==="retained"){
   const retained=await readOverviewRetainedGuests(canViewBirthdayContext&&new URL(request.url).searchParams.get("projection")!=="country-context");
   if(new URL(request.url).searchParams.get("projection")==="country-context"){
    if(!retained?.guestCountriesRepresented)return Response.json({ok:false,error:"No retained country context for this date."},{status:404,headers:{"cache-control":"no-store"}});
    const aggregate=retained.guestCountriesRepresented;
    const countries={countries:aggregate.countries.map(({code,name,count})=>({code,name,count})),uniqueCountries:aggregate.uniqueCountries,representedGuests:aggregate.representedGuests,totalGuests:aggregate.totalGuests,unknownGuests:aggregate.unknownGuests};
    return Response.json({ok:true,retained:true,date:retained.date,nationalityConfirmedAt:retained.nationalityConfirmedAt,guestCountriesRepresented:countries},{headers:{"cache-control":"no-store"}});
   }
   if(retained?.bookedBirthdays&&canViewBirthdayContext&&await userHasPermissionResolved(user,'HOUSE_STATE_VIEW'))retained.bookedBirthdays=await withBirthdayReadiness(retained.bookedBirthdays,retained.date);
   if(retained&&!canViewBirthdayContext){delete (retained as {birthdayPresence?:unknown}).birthdayPresence;delete (retained as {birthdayHistory?:unknown}).birthdayHistory;}
   return Response.json(retained??{ok:false,error:"No confirmed guest snapshot for this date."},{status:retained?200:404,headers:{"cache-control":"no-store"}});
  }
  if(request&&new URL(request.url).searchParams.get('view')==='returning-arrivals'){
   // This narrow screen requires ordinary guest/property access. It does not
   // expose the rest of the published Brief or grant Brief permissions.
   if(!canViewGuests)return permissionDenied('GUEST_VIEW');
   const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   if(new URL(request.url).searchParams.get('date')!==day)return Response.json({ok:false,error:'Select the current Mexico City arrival date.'},{status:400,headers:{'cache-control':'no-store'}});
   const {readReturningArrivals}=await import('@/server/returning-arrivals-read');
   return Response.json(await readReturningArrivals(day),{headers:{'cache-control':'no-store'}});
  }
  const result=await getCanonicalCloudbedsGuests();
  // Gap identities are exposed only by the permission-gated operational detail route.
  const {countryContextGaps:_privateGaps,countryContextEvidence:_privateCountryEvidence,...publicData}=result.data;
  if(result.data.source==="SYNTHETIC_PREVIEW"){
   const guestDataCoverage=calculateGuestDataCoverage({guests:result.data.guests,nationalities:result.data.nationalities,guestCountriesRepresented:result.data.guestCountriesRepresented,residenceCountries:result.data.residenceCountries,nationalityTruth:result.data.nationalityTruth,expectedGuests:result.data.guests.length,dobSourceAvailable:true,serviceDate:result.data.date});
   return Response.json({...publicData,birthdayPlanning:{},travelParty:null,dobDiagnostics:null,dobRosterDiagnostics:{source:"synthetic-preview",rows:result.data.guests.length,expectedGuests:result.data.guests.length,shortfall:0},birthdayDobDiagnostics:null,guestDataCoverage,guestDataControl:null,sync:result.sync},{headers:{"cache-control":"no-store"}});
  }
  // Travel attribution is independent of DOB membership and governance. Start it
  // alongside the canonical sources, without holding DOB work behind it.
  const travelPartyRead=getCloudbedsTravelPartySummary().catch(()=>null);
  const [nationality,today]=await Promise.all([
   getCanonicalCloudbedsNationalities().catch(()=>null),
   getCanonicalCloudbedsToday().catch(()=>null),
  ]);

  const nationalities=nationality?.data.nationalities??result.data.nationalities;
  const expectedGuests=today?.data.counts.inHouseGuests??nationalities.totalGuests??result.data.guests.length;
  const dobSnapshot=await getCloudbedsDobSnapshot({date:result.data.date,horizonEnd:result.data.birthdayHorizonEnd,fallbackGuests:result.data.guests,expectedGuests});
  // The snapshot can refresh DOB truth: coverage must still be read afterward.
  const dobProjection=await readCurrentDobCoverage(result.data.date);
  const birthdayProjection=canonicalBirthdayProjection(dobSnapshot,today,dobProjection.emptyTodayAsOf);
  if(birthdayProjection.bookedBirthdays&&canViewBirthdayContext&&await userHasPermissionResolved(user,'HOUSE_STATE_VIEW'))birthdayProjection.bookedBirthdays=await withBirthdayReadiness(birthdayProjection.bookedBirthdays,dobSnapshot.date);
  const upcomingBirthdays=birthdayProjection.upcomingBirthdays;
  // Optional context and saved governance receipts are independent reads.
  const birthdayPlanningRead=getBirthdayPartyContexts(upcomingBirthdays).catch(()=>({}));
  const guestDataCoverage=calculateGuestDataCoverage({guests:dobProjection.guests,nationalities,nationalityTruth:nationality?.data.nationalityTruth,residenceCountries:nationality?.data.residenceCountries??result.data.residenceCountries,guestCountriesRepresented:(nationality?.data??result.data).guestCountriesRepresented,expectedGuests:dobProjection.coverage.expectedGuests,serviceDate:result.data.date,dobCoverage:dobProjection.coverage});
  const receipt=await readScheduledOperationalReceipt('GUEST_CONTROLS',result.data.date);
  const {guestDataControl=null,dobThreeS=null,nationalityThreeS=null}=receipt?.value as Awaited<ReturnType<typeof refreshScheduledGuestControls>>|undefined??{};

  const dobByGuest=new Map([...dobSnapshot.birthdays.guests,...dobSnapshot.roster.guests].map(guest=>[dobGuestKey(guest),guest] as const));
  const guests=result.data.guests.map(guest=>{const enriched=dobByGuest.get(dobGuestKey(guest));return enriched?{...guest,birthDate:enriched.birthDate}:guest});
  const birthdays=upcomingBirthdays.filter(guest=>guest.birthdayToday);
  const [travelParty,birthdayPlanning]=await Promise.all([travelPartyRead,birthdayPlanningRead]);

  return Response.json({
   ...publicData,
   guests,
   ...birthdayProjection,
   ...(canViewBirthdayContext?{birthdayVerification:await readBirthdayDeskVerification(dobSnapshot)}:{}),
   ...(!canViewBirthdayContext?{birthdayPresence:undefined,birthdayHistory:undefined}:{}),
   birthdayPlanning,
   ...(nationality?{nationalities:nationality.data.nationalities,residenceCountries:nationality.data.residenceCountries,guestCountriesRepresented:nationality.data.guestCountriesRepresented,nationalityConfirmedAt:nationality.sync.syncedAt,nationalityTruth:nationality.data.nationalityTruth,residenceCountryTruth:nationality.data.residenceCountryTruth,nationalityDiagnostics:nationality.data.diagnostics}:{}),
   travelParty,
   dobDiagnostics:dobSnapshot.roster.diagnostics,
   dobRosterDiagnostics:{source:"canonical-dob-snapshot",rows:dobProjection.coverage.sourceObservedPopulation,expectedGuests:dobProjection.coverage.expectedGuests,shortfall:dobProjection.coverage.profileMissing},
   birthdayDobDiagnostics:dobSnapshot.birthdays.diagnostics,
   guestDataCoverage,
   guestDataControl,
   governanceSource:{state:receipt?.state??'UNAVAILABLE',confirmedAt:receipt?.confirmedAt??null},
   dobThreeS:dobThreeS?{standardId:"std-frontdesk-dob-capture",standardVersion:1,trigger:"CLOUDBEDS_GUEST_DOB_CAPTURE",evaluation:dobThreeS.evaluation,requirementId:dobThreeS.requirementId}:null,
   nationalityThreeS:nationalityThreeS?{standardId:"std-frontdesk-nationality-capture",standardVersion:"fromResidenceFallback" in nationalityThreeS.evaluation?2:1,trigger:"CLOUDBEDS_GUEST_NATIONALITY_CAPTURE",evaluation:nationalityThreeS.evaluation,requirementId:nationalityThreeS.requirementId}:null,
   sync:result.sync,
  },{headers:{"cache-control":"no-store"}});
 }catch(error){
  return cloudbedsFailureResponse(error,"Guest intelligence unavailable.")!;
 }
}
