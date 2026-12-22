import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
const {overviewOperatingMetrics}=createRequire(import.meta.url)('../src/domain/overview-operating-metrics.ts');

test('Overview activity uses guest populations, retains them on refresh, and labels unavailable evidence',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-09-16T20:00:00Z'));
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 // Browser-only response evidence: no hosted credentials or operational database writes.
 let activity={arrivalGuests:41,pendingArrivalGuests:16,departureGuests:63,pendingDepartureGuests:21,arrivalUnits:34,pendingArrivalUnits:11,departureUnits:57,pendingDepartureUnits:20,extendedDepartureGuests:1,extendedDepartureUnits:1,inHouseUnits:65,inHouseGuests:78,diagnostics:{arrivals:{state:'COMPLETE',unresolvedRecords:0,unassignedUnits:0,excludedReservations:0},departures:{state:'COMPLETE',unresolvedRecords:0,unassignedUnits:0,excludedReservations:0},inHouse:{state:'COMPLETE',unresolvedRecords:0,unassignedUnits:0,excludedReservations:0}}};
 let freshness='LIVE';let financialRequests=0,alertRequests=0;const financialPaths=new Set();
 page.on('request',r=>{if(r.url().includes('/api/operations/overview-financial-pulse')){financialRequests++;financialPaths.add(new URL(r.url()).search)}if(r.url().includes('/api/operations/management-alerts'))alertRequests++;});
 const response=await page.request.get('/api/operations/staff-overview?surface=house');expect(response.ok()).toBe(true);const base=await response.json();
 await page.route('**/api/operations/staff-overview*',route=>{const snapshot={ok:true,date:'2026-09-16',asOf:'2026-09-16T19:59:52Z',activity,counts:{arrivals:28,departures:40,inHouseGuests:84,inHouseReservations:70,pendingArrivalUnits:5,pendingDepartureUnits:6,occupancyPct:75,bookedUnits:87,availableUnits:116,occupiedUnits:76,configuredBedCapacity:122,occupancyEstimated:false,housekeepingAvailable:false},housekeeping:[]};return route.fulfill({json:{...base,operatingDate:snapshot.date,calendarDate:snapshot.date,asOf:snapshot.asOf,today:{state:freshness==='LIVE'?'CURRENT':'LAST_CONFIRMED',date:snapshot.date,asOf:snapshot.asOf,source:'Synthetic saved PMS',data:{date:snapshot.date,metrics:overviewOperatingMetrics(snapshot,freshness==='LIVE','TODAY')}}}});});
 const card=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Today',exact:true})});
 const metric=label=>card.locator('[class*="metricGrid"] > div').filter({has:page.getByText(label,{exact:true})}).filter({has:page.locator('b')});
 await page.goto('/operations/overview');
 await expect(card).toContainText('34 accommodation segments · 16 guests still to check in');
 const map=page.locator('[data-overview-slot="countries"] + [data-overview-slot="map"]');
 const checkMapPosition=()=>expect.poll(()=>map.evaluate(el=>{
   const above=el.previousElementSibling;
   const gap=el.getBoundingClientRect().top-above.getBoundingClientRect().bottom;
   const rowGap=parseFloat(getComputedStyle(el.parentElement).rowGap)||0;
   return Math.abs(gap-rowGap);
 })).toBeLessThan(1);
 await expect(map).toBeVisible();
 await checkMapPosition();
 await expect(page.locator('[data-overview-slot="map"]')).toHaveCount(1);
 await expect(card).toContainText('57 accommodation segments · 21 guests remaining · 1 extended');
 await expect(metric('Arrivals today').locator('b')).toHaveText('41');
 await expect(metric('Departures today').locator('b')).toHaveText('63');
 await expect(metric('Guests in house').locator('b')).toHaveText('78');
 await expect.poll(()=>financialRequests).toBe(2);expect([...financialPaths].sort()).toEqual(['?section=bar','?section=bed']);await expect.poll(()=>alertRequests).toBe(1);
 await page.reload();await expect(metric('Arrivals today').locator('b')).toHaveText('41');
 await expect(map).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await checkMapPosition();
 const created=await page.request.post('/api/auth/users',{data:{displayName:'E2E activity Reception',userCode:'94',pin:'9753',role:'Reception',permissions:['HOUSE_OVERVIEW_VIEW','IN_HOUSE_GUEST_VIEW','HOUSE_MAP_VIEW'],properties:['8335835769864192']}});
 expect(created.ok(),await created.text()).toBe(true);
 const reception=await page.request.post('/api/auth/login',{data:{userCode:'94',pin:'9753'}});expect(reception.ok()).toBe(true);
 const receptionToken=reception.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:receptionToken,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 await page.reload();await expect(metric('Arrivals today').locator('b')).toHaveText('41');await expect(metric('Guests in house').locator('b')).toHaveText('78');
 await expect(map).toBeVisible();
 await checkMapPosition();
 freshness='STALE';await page.reload();await expect(card).toContainText('LAST CONFIRMED · Synthetic saved PMS');await expect(metric('Arrivals today').locator('b')).toHaveText('41');
 activity=undefined;await page.reload();await expect(card).toContainText('Guest-level arrival evidence unavailable');await expect(metric('Arrivals today').locator('b')).not.toHaveText('28');
});

test('Overview shows retained birthday and nationality before fresh guest work completes',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-09-26T17:01:00Z'));
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 let release;const pending=new Promise(resolve=>{release=resolve});
 const retained={ok:true,date:'2026-09-26',retained:true,birthdays:[{guestName:'Synthetic birthday',birthdayDate:'2026-09-26',birthdayInDays:0}],upcomingBirthdays:[{guestName:'Synthetic birthday',birthdayInDays:0}],birthdayHorizonDays:7,birthdayHorizonEnd:'2026-10-02',dobSync:{status:'PARTIAL',lastConfirmedAt:'2026-09-26T17:00:00Z',todayCheck:{date:'2026-09-26',lastAttemptAt:'2026-09-26T17:00:00Z',confirmedAt:'2026-09-26T17:00:00Z',status:'COMPLETE',partialCoverage:true},quality:{birthdays:{status:'PARTIAL',populationComplete:true,unresolved:36}}},guestDataCoverage:{expectedGuests:86,dobKnown:50,dobUnknown:36,dobCoverageStatus:'AVAILABLE'},nationalities:{countries:[],representedGuests:0,unknownGuests:86,totalGuests:86},nationalityTruth:{KNOWN:0,UNKNOWN:59,CONFLICT:0,INCOMPLETE:27}};
 const stamp='2026-09-26T17:00:00Z',dobCoverage={expectedGuests:86,populationAvailable:true,populationComplete:true,profileRecords:86,dobKnown:50,dobUnknown:36,dobIdentifiedMissing:36,dobUnresolved:0,dobCoverageStatus:'AVAILABLE',sourceStatus:'PARTIAL',coveragePct:50/86*100,populationAsOf:stamp,dobEvidenceAsOf:stamp,dobAttemptAsOf:stamp};
 retained.guestDataCoverage={...dobCoverage,dobCoverage};retained.guestCountriesRepresented={countries:[],totalGuests:86,representedGuests:0,unknownGuests:86,uniqueCountries:0,fromExplicitNationality:0,fromResidenceFallback:0};retained.nationalityConfirmedAt=stamp;
 const base=await (await page.request.get('/api/operations/staff-overview?surface=house')).json();
 await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:{...base,calendarDate:retained.date,operatingDate:retained.date,asOf:stamp,context:{state:'LAST_CONFIRMED',asOf:stamp,source:'Synthetic retained birthday snapshot',data:{turnovers:null,awaitingVerification:null,birthdayDate:retained.date,birthdays:1,birthdaysTomorrow:0,laterBirthdays:0,dobCoverage,birthdayNames:['Synthetic birthday'],birthdayEvidence:{state:'LAST_CONFIRMED',asOf:stamp,detail:'last-confirmed birthday snapshot'}}},countries:{state:'LAST_CONFIRMED',asOf:stamp,source:'Synthetic retained country snapshot',data:retained.guestCountriesRepresented}}}));
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',async route=>{
  if(new URL(route.request().url()).searchParams.get('view')==='retained')return route.fulfill({json:retained});
  await pending;return route.fulfill({status:503,json:{ok:false,error:'Synthetic provider unavailable'}});
 });
 await page.goto('/operations/overview');
 await expect(page.locator('[data-birthday-card]').getByText('Last confirmed in-house birthdays today: 1',{exact:true})).toBeVisible();
 await expect(page.getByText('50/86 DOBs',{exact:true})).toBeVisible();
 await expect(page.locator('[data-birthday-card]')).toContainText('LAST_CONFIRMED');
 const nationality=page.locator('section.card').filter({has:page.getByRole('heading',{name:'House makeup · countries represented',exact:true})});
 await expect(nationality).toContainText('0 / 86 guests represented');
 const failedRefresh=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/integrations/cloudbeds/guest-intelligence'&&!new URL(r.url()).searchParams.has('view')&&r.status()===503);release();await failedRefresh;await expect(page.locator('[data-birthday-card]')).toContainText('Last confirmed in-house birthdays today: 1');
 await expect(page.locator('[data-birthday-card]').getByText('Last confirmed in-house birthdays today: 1',{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByText('50/86 DOBs',{exact:true})).toBeVisible();
});
