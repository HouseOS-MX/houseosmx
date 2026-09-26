import {test,expect} from '@playwright/test';

test('Overview activity uses guest populations, retains them on refresh, and labels unavailable evidence',async({page})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 // Browser-only response evidence: no hosted credentials or operational database writes.
 let activity={arrivalGuests:41,pendingArrivalGuests:16,departureGuests:63,pendingDepartureGuests:21,arrivalUnits:34,pendingArrivalUnits:11,departureUnits:57,pendingDepartureUnits:20,extendedDepartureGuests:1,extendedDepartureUnits:1,inHouseUnits:65,inHouseGuests:78,diagnostics:{arrivals:{state:'COMPLETE',unresolvedRecords:0,unassignedUnits:0,excludedReservations:0},departures:{state:'COMPLETE',unresolvedRecords:0,unassignedUnits:0,excludedReservations:0},inHouse:{state:'COMPLETE',unresolvedRecords:0,unassignedUnits:0,excludedReservations:0}}};
 let freshness='LIVE';let financialRequests=0,alertRequests=0;const financialPaths=new Set();
 page.on('request',r=>{if(r.url().includes('/api/operations/overview-financial-pulse')){financialRequests++;financialPaths.add(new URL(r.url()).search)}if(r.url().includes('/api/operations/management-alerts'))alertRequests++;});
 await page.route('**/api/integrations/cloudbeds/today',r=>r.fulfill({json:{ok:true,date:'2026-09-16',asOf:'2026-09-17T02:59:52Z',sync:{freshness},activity,counts:{arrivals:28,departures:40,inHouseGuests:84,inHouseReservations:70,pendingArrivalUnits:5,pendingDepartureUnits:6,occupancyPct:75,bookedUnits:87,availableUnits:116,occupiedUnits:76,configuredBedCapacity:122,housekeepingAvailable:false},housekeeping:[]}}));
 const card=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Today',exact:true})});
 const metric=label=>card.locator('[class*="metricGrid"] > div').filter({has:page.getByText(label,{exact:true})}).filter({has:page.locator('b')});
 await page.goto('/operations/overview');
 await expect(card).toContainText('34 accommodation segments · 16 guests still to check in');
 await expect(card).toContainText('57 accommodation segments · 21 guests remaining · 1 extended');
 await expect(metric('Arrivals today').locator('b')).toHaveText('41');
 await expect(metric('Departures today').locator('b')).toHaveText('63');
 await expect(metric('Guests in house').locator('b')).toHaveText('78');
 await expect.poll(()=>financialRequests).toBe(4);expect([...financialPaths].sort()).toEqual(['?section=bar','?section=bar&view=retained','?section=bed','?section=bed&view=retained']);await expect.poll(()=>alertRequests).toBe(1);
 await page.reload();await expect(metric('Arrivals today').locator('b')).toHaveText('41');
 const created=await page.request.post('/api/auth/users',{data:{displayName:'E2E activity Reception',userCode:'94',pin:'9753',role:'Reception',permissions:['HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']}});
 expect(created.ok(),await created.text()).toBe(true);
 const reception=await page.request.post('/api/auth/login',{data:{userCode:'94',pin:'9753'}});expect(reception.ok()).toBe(true);
 const receptionToken=reception.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:receptionToken,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 await page.reload();await expect(metric('Arrivals today').locator('b')).toHaveText('41');await expect(metric('Guests in house').locator('b')).toHaveText('78');
 freshness='STALE';await page.reload();await expect(card).toContainText('last-known · freshness unconfirmed');await expect(metric('Arrivals today').locator('b')).toHaveText('41');
 activity=undefined;await page.reload();await expect(card).toContainText('Guest-level arrival evidence unavailable');await expect(metric('Arrivals today').locator('b')).not.toHaveText('28');
});

test('Overview shows retained birthday and nationality before fresh guest work completes',async({page})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 let release;const pending=new Promise(resolve=>{release=resolve});
 const retained={ok:true,date:'2026-09-26',retained:true,birthdays:[{guestName:'Synthetic birthday',birthdayInDays:0}],upcomingBirthdays:[{guestName:'Synthetic birthday',birthdayInDays:0}],birthdayHorizonDays:7,birthdayHorizonEnd:'2026-10-02',dobSync:{status:'PARTIAL',lastConfirmedAt:'2026-09-26T17:00:00Z'},guestDataCoverage:{expectedGuests:86,dobKnown:50,dobUnknown:36,dobCoverageStatus:'AVAILABLE'},nationalities:{countries:[],representedGuests:0,unknownGuests:86,totalGuests:86},nationalityTruth:{KNOWN:0,UNKNOWN:59,CONFLICT:0,INCOMPLETE:27}};
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',async route=>{
  if(new URL(route.request().url()).searchParams.get('view')==='retained')return route.fulfill({json:retained});
  await pending;return route.fulfill({status:503,json:{ok:false,error:'Synthetic provider unavailable'}});
 });
 await page.goto('/operations/overview');
 await expect(page.getByText('1 birthday today',{exact:true})).toBeVisible();
 await expect(page.getByText('50/86 DOBs',{exact:true})).toBeVisible();
 await expect(page.locator('[data-houseos-tomorrow-lookahead]')).toContainText('last-confirmed birthday snapshot');
 const nationality=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Guests in house · nationality',exact:true})});
 await expect(nationality).toContainText('0/86 in-house guests with explicit nationality');
 release();await expect(page.getByText(/Last confirmed · latest refresh unavailable/)).toBeVisible();
 await expect(page.getByText('1 birthday today',{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByText('50/86 DOBs',{exact:true})).toBeVisible();
});
