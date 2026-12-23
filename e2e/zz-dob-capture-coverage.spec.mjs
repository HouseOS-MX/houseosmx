import {dobOverview} from './overview-fixture.mjs';
import {test,expect} from '@playwright/test';

for(const [path,viewport] of [['/operations/overview',{width:1280,height:900}],['/operations/overview',{width:390,height:844}],['/app',{width:1024,height:768}]]){
 test(`DOB capture remains available with unresolved identities on ${path} at ${viewport.width}px`,async({page})=>{
  await page.setViewportSize(viewport);await page.clock.setFixedTime(new Date('2026-10-03T23:01:00Z'));
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  const dobCoverage={populationAvailable:true,profileRecords:85,sourceStatus:'PARTIAL',expectedGuests:94,dobKnown:83,dobUnknown:11,dobCoverageStatus:'AVAILABLE',populationComplete:false,dobIdentifiedMissing:2,dobUnresolved:9,populationAsOf:'2026-10-03T23:00:00Z',dobEvidenceAsOf:'2026-10-03T22:50:00Z',dobAttemptAsOf:'2026-10-03T22:50:00Z',coveragePct:83/94*100};
  const coverage={...dobCoverage,dobCoverage},missingGuests=['First','Second'].map((name,index)=>({guestID:`synthetic-${index}`,guestName:`Synthetic ${name}`,reservationID:`synthetic-reservation-${index}`,checkIn:'2026-10-01',checkOut:'2026-10-05',dobStatus:'MISSING',checkInAudit:{attribution:'HISTORY_NOT_CAPTURED'}}));
  await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,date:'2026-10-03',guestDataCoverage:coverage,guests:[],birthdays:[],upcomingBirthdays:[]}}));
  await page.route('**/api/integrations/cloudbeds/dob-missing?**',route=>new URL(route.request().url()).searchParams.has('view')?route.fulfill({status:503,json:{ok:false}}):route.fulfill({json:{ok:true,propertyId:'8335835769864192',date:'2026-10-03',coverage,missingGuests,identifiedMissingCount:2,unattributedMissingCount:9,unresolvedDobCount:9,tracking:{status:'UNAVAILABLE'},governedRequirement:null}}));
  await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:dobOverview(coverage)}));
  await page.goto(path);
  const cake=page.getByRole('button',{name:'Open in-house guests missing date of birth'});
  await expect(cake.getByText('83/94 DOBs')).toBeVisible();
  await expect(cake.getByText(/88\.3%/)).toBeVisible();
  await expect(cake.getByText('View 11 gaps')).toBeVisible();
  await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
  await expect(dialog).toContainText('2 named guests without a DOB + 9 unresolved identity positions');await expect(dialog).toContainText('Missing guest profiles · 9 unresolved positions');await expect(dialog).toContainText('Synthetic First');await expect(dialog).toContainText('Synthetic Second');
  await expect(dialog).not.toContainText('Every current in-house guest has a DOB.');
  await dialog.getByRole('button',{name:'Refresh DOB details'}).click();await expect(dialog).toContainText('2 named guests without a DOB + 9 unresolved identity positions');
  if(viewport.width===1280)await page.screenshot({path:test.info().outputPath('dob-capture-detail.png')});
  await dialog.getByRole('button',{name:'Close DOB data gaps'}).click();await page.reload();await expect(cake.getByText('83/94 DOBs')).toBeVisible();await expect(cake).toHaveAttribute('title',/2 missing DOBs.*9 missing guest profiles/);
  await cake.getByText('View 11 gaps').click();
  await expect(dialog.getByText('Synthetic First',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Close DOB data gaps'}).click();
  if(viewport.width===1280){await cake.scrollIntoViewIfNeeded();await page.screenshot({path:test.info().outputPath('dob-capture-cake.png')});}
 });
}
