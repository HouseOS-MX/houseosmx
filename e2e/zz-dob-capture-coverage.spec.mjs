import {test,expect} from '@playwright/test';

for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
 test(`DOB capture remains available with unresolved identities at ${viewport.width}px`,async({page})=>{
  await page.setViewportSize(viewport);
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  const dobCoverage={expectedGuests:94,dobKnown:83,dobUnknown:11,dobCoverageStatus:'AVAILABLE',populationComplete:false,dobIdentifiedMissing:2,dobUnresolved:9,populationAsOf:'2026-10-03T23:00:00Z',dobEvidenceAsOf:'2026-10-03T22:50:00Z',dobAttemptAsOf:'2026-10-03T22:50:00Z',coveragePct:83/94*100};
  const coverage={...dobCoverage,dobCoverage},missingGuests=['First','Second'].map((name,index)=>({guestID:`synthetic-${index}`,guestName:`Synthetic ${name}`,reservationID:`synthetic-reservation-${index}`,checkIn:'2026-10-01',checkOut:'2026-10-05',dobStatus:'MISSING',checkInAudit:{attribution:'HISTORY_NOT_CAPTURED'}}));
  await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,guestDataCoverage:coverage}}));
  await page.route('**/api/integrations/cloudbeds/dob-missing',route=>route.fulfill({json:{ok:true,coverage,missingGuests,identifiedMissingCount:2,unattributedMissingCount:9,unresolvedDobCount:9,tracking:{status:'UNAVAILABLE'},governedRequirement:null}}));
  await page.goto('/operations/overview');
  const cake=page.getByRole('button',{name:'Open in-house guests missing date of birth'});
  await expect(cake).toContainText('83/94 DOBs');await expect(cake).toContainText('88% of in-house guests · 11 not captured');
  await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
  await expect(dialog).toContainText('2 identified guests without DOB · 9 unresolved positions');await expect(dialog).toContainText('Synthetic First');await expect(dialog).toContainText('Synthetic Second');
  await expect(dialog).not.toContainText('Every current in-house guest has a DOB.');
  await dialog.getByRole('button',{name:'Refresh DOB details'}).click();await expect(dialog).toContainText('2 identified guests without DOB · 9 unresolved positions');
  if(viewport.width===1280)await page.screenshot({path:'../../outputs/lane-b-dob-capture-local-detail.png'});
  await dialog.getByRole('button',{name:'Close DOB data gaps'}).click();await page.reload();await expect(cake).toContainText('83/94 DOBs');await expect(cake).toContainText('11 not captured');
  if(viewport.width===1280){await cake.scrollIntoViewIfNeeded();await page.screenshot({path:'../../outputs/lane-b-dob-capture-local-cake.png'});}
 });
}
