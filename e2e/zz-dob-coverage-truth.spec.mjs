import {dobOverview} from './overview-fixture.mjs';
import {test,expect} from '@playwright/test';

async function owner(page){
 await page.clock.setFixedTime(new Date('2026-10-03T13:10:00Z'));
 if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||!process.env.HOUSEOS_DB_PATH)throw new Error('Local synthetic browser fixture only');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
}
function coverage(expected=103,complete=false,stamp='2026-10-03T13:00:00Z'){
 const known=complete?expected-1:86,missing=expected-known;
 const model={expectedGuests:expected,populationAvailable:true,populationComplete:true,profileRecords:expected,profileMissing:0,dobKnown:known,dobUnknown:missing,dobIdentifiedMissing:missing,dobUnresolved:0,dobCoverageStatus:'AVAILABLE',coveragePct:known/expected*100,birthdayAlertsComplete:false,sourceStatus:complete?'COMPLETE':'PARTIAL',populationAsOf:stamp,dobEvidenceAsOf:stamp,dobAttemptAsOf:stamp,reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE'};
 return{...model,dobCoverage:model};
}
function detail(value){return{ok:true,propertyId:'8335835769864192',date:'2026-10-03',asOf:value.dobCoverage.populationAsOf,coverage:value,identifiedMissingCount:value.dobIdentifiedMissing,unresolvedDobCount:value.dobUnresolved,unattributedMissingCount:0,missingGuests:Array.from({length:value.dobIdentifiedMissing},(_,i)=>({guestID:`missing-${i}`,reservationID:`r-${i}`,guestName:`Synthetic current guest ${i+1}`,checkIn:'2026-10-03',checkOut:'2026-10-05',dobStatus:'MISSING',checkInAudit:{attribution:'HISTORY_NOT_CAPTURED'}})),tracking:{status:'ACTIVE'},governedRequirement:null};}

test('Partial DOB coverage agrees across cake and detail, converges 103 to 102 and survives reload',async({page})=>{
 await owner(page);let value=coverage(),reads=0;
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,date:'2026-10-03',guestDataCoverage:value,birthdays:[],upcomingBirthdays:[]}}));
 await page.route('**/api/integrations/cloudbeds/dob-missing?**',route=>{if(new URL(route.request().url()).searchParams.has('view'))return route.fulfill({status:503,json:{ok:false}});reads++;return route.fulfill({json:detail(value)});});
 await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:dobOverview(value)}));
 await page.goto('/operations/overview');expect(await page.evaluate(()=>new Date().toISOString())).toBe('2026-10-03T13:10:00.000Z');const cake=page.locator('[data-houseos-dob-cake]');
 await expect(cake).toContainText('86/103 DOBs');await expect(cake).toContainText('83.5%');await expect(cake).toHaveAttribute('title',/17 missing DOBs/);await expect(cake).not.toContainText(/PARTIAL|unresolved|identified|proven|SOURCE/i);
 await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
 await expect(dialog).toContainText('86/103');await expect(dialog).toContainText('Missing DOBs');await expect(dialog.getByText(/^Synthetic current guest/)).toHaveCount(17);
 value=coverage(102,false,'2026-10-03T13:01:00Z');
 await dialog.getByRole('button',{name:'Refresh DOB details'}).click();
 await expect(dialog).toContainText('86/102');await expect(dialog.getByText(/^Synthetic current guest/)).toHaveCount(16);await expect(cake).toContainText('86/102 DOBs');await expect(cake).toHaveAttribute('title',/16 missing DOBs/);expect(reads).toBe(2);
 await dialog.getByRole('button',{name:'Close DOB data gaps'}).click();await page.reload();await expect(cake).toContainText('86/102 DOBs');await cake.click();await expect(dialog).toContainText('86/102');await expect(dialog.getByText(/^Synthetic current guest/)).toHaveCount(16);
});

test('Complete same-population coverage permits exact math and rejects an older detail response',async({page})=>{
 await owner(page);let value=coverage(102,true,'2026-10-03T13:10:00Z'),response=detail(value);
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,date:'2026-10-03',guestDataCoverage:value,birthdays:[],upcomingBirthdays:[]}}));
 await page.route('**/api/integrations/cloudbeds/dob-missing?**',route=>new URL(route.request().url()).searchParams.has('view')?route.fulfill({status:503,json:{ok:false}}):route.fulfill({json:response}));
 await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:dobOverview(value)}));
 await page.goto('/operations/overview');expect(await page.evaluate(()=>new Date().toISOString())).toBe('2026-10-03T13:10:00.000Z');const cake=page.locator('[data-houseos-dob-cake]');
 await expect(cake).toContainText('101/102 DOBs');await expect(cake).toContainText('99.0%');await expect(cake).toHaveAttribute('title',/1 missing DOBs/);await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
 await expect(dialog).toContainText('101/102');await expect(dialog).toContainText('99% DOB capture rate');
 response=detail(coverage(103,false,'2026-10-03T13:00:00Z'));await dialog.getByRole('button',{name:'Refresh DOB details'}).click();
 await expect(dialog).toContainText('Current DOB population changed');await expect(cake).toContainText('101/102 DOBs');
 response=detail(value);await dialog.getByRole('button',{name:'Refresh DOB details'}).click();await expect(dialog).toContainText('101/102');await expect(dialog).not.toContainText('Current DOB population changed');
});

test('Unavailable current PMS population blocks DOB arithmetic and click-through',async({page})=>{
 await owner(page);const value=coverage();value.populationAvailable=false;value.populationComplete=false;value.dobCoverageStatus='UNAVAILABLE';value.dobUnknown=null;value.dobCoverage={...value.dobCoverage,populationAvailable:false,populationComplete:false,dobCoverageStatus:'UNAVAILABLE',dobUnknown:null,coveragePct:null};
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,date:'2026-10-03',guestDataCoverage:value,birthdays:[],upcomingBirthdays:[]}}));
 await page.route('**/api/integrations/cloudbeds/dob-missing?**',route=>route.fulfill({status:502,json:{ok:false,error:'Authoritative current in-house PMS population unavailable.'}}));
 await page.route('**/api/operations/staff-overview*',route=>route.fulfill({json:dobOverview(value)}));
 await page.goto('/operations/overview');expect(await page.evaluate(()=>new Date().toISOString())).toBe('2026-10-03T13:10:00.000Z');const cake=page.locator('[data-houseos-dob-cake]');await expect(cake).toContainText('DOB UNAVAILABLE');await expect(cake).not.toContainText(/PARTIAL|unresolved|identified|proven|SOURCE|%|\d+ missing/i);
 await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});await expect(dialog).toContainText('PMS population unavailable');await expect(dialog.getByText('DOB MISSING',{exact:true})).toHaveCount(0);
});

test('Cloudbeds outage keeps dated anonymous counts across reload on Overview and Front Desk, then restores fresh data',async({page})=>{
 await owner(page);
 await page.setViewportSize({width:390,height:844});
 const date='2026-10-03',stamp=date+'T13:00:00Z',current=date+'T14:10:00Z';
 await page.clock.setFixedTime(new Date(current));
 let stale=true;
 const population=()=>stale?coverage(103,false,stamp):coverage(102,true,current);
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',r=>r.fulfill({json:{ok:true,date,guestDataCoverage:population(),guests:[],birthdays:[],upcomingBirthdays:[]}}));
 await page.route('**/api/operations/staff-overview*',r=>{
  const sample=dobOverview(population());
  if(stale){
   const context=sample.context.data;
   context.historicalDob=context.dobCoverage;
   delete context.dobCoverage;
   context.historicalTurnover={date,asOf:stamp,count:27};
  }
  return r.fulfill({json:sample});
 });
 await page.route('**/api/integrations/cloudbeds/dob-missing?**',r=>r.fulfill({status:502,json:{ok:false,error:'STALE · 07:00 CDMX · 86/103 DOBs · 17 gaps. In-house confirmation expired.'}}));
 for(const path of ['/operations/overview','/app']){
  stale=true;
  await page.goto(path);
  const cake=page.getByRole('button',{name:/Open DOB gap summary/});
  await expect(cake).toContainText('86/103 DOBs');
  await expect(cake.locator('[data-dob-stale]')).toContainText('07:00 CDMX');
  if(path==='/operations/overview')await expect(page.locator('[data-overview-slot=context]')).toContainText('CLOUDBEDS STALE');
  await cake.click();
  const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
  await expect(dialog).toContainText('17 gaps');
  await expect(dialog).not.toContainText('Synthetic current guest');
  await page.reload();
  await expect(cake).toContainText('86/103 DOBs');
  stale=false;
  await page.reload();
  await expect(page.getByRole('button',{name:'Open in-house guests missing date of birth'})).toContainText('101/102 DOBs');
  await expect(page.locator('[data-dob-stale]')).toHaveCount(0);
 }
});
