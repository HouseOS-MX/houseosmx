import {test,expect} from '@playwright/test';

async function owner(page){
 if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||!process.env.HOUSEOS_DB_PATH)throw new Error('Local synthetic browser fixture only');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
}
function coverage(expected=103,complete=false,stamp='2026-10-03T13:00:00Z'){
 const known=complete?expected-1:86,missing=complete?1:3,unresolved=complete?0:expected-known-missing;
 const model={expectedGuests:expected,populationAvailable:true,populationComplete:complete,profileRecords:expected-unresolved,profileMissing:unresolved,dobKnown:known,dobUnknown:complete?missing:null,dobIdentifiedMissing:missing,dobUnresolved:unresolved,dobCoverageStatus:complete?'AVAILABLE':'PARTIAL',coveragePct:complete?known/expected*100:null,birthdayAlertsComplete:false,sourceStatus:complete?'COMPLETE':'PARTIAL',populationAsOf:stamp,dobEvidenceAsOf:stamp,dobAttemptAsOf:stamp,reconciliation:'CURRENT_PMS_MEMBERSHIP_WITH_RETAINED_DOB_EVIDENCE'};
 return{...model,dobCoverage:model};
}
function detail(value){return{ok:true,date:'2026-10-03',asOf:value.dobCoverage.populationAsOf,coverage:value,identifiedMissingCount:value.dobIdentifiedMissing,unresolvedDobCount:value.dobUnresolved,unattributedMissingCount:0,missingGuests:Array.from({length:value.dobIdentifiedMissing},(_,i)=>({guestID:`missing-${i}`,reservationID:`r-${i}`,guestName:`Synthetic current guest ${i+1}`,checkIn:'2026-10-03',checkOut:'2026-10-05',dobStatus:'MISSING',checkInAudit:{attribution:'HISTORY_NOT_CAPTURED'}})),tracking:{status:'ACTIVE'},governedRequirement:null};}

test('Partial DOB coverage agrees across cake and detail, converges 103 to 102 and survives reload',async({page})=>{
 await owner(page);let value=coverage(),reads=0;
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,guestDataCoverage:value,birthdays:[],upcomingBirthdays:[]}}));
 await page.route('**/api/integrations/cloudbeds/dob-missing',route=>{reads++;return route.fulfill({json:detail(value)});});
 await page.goto('/operations/overview');const cake=page.locator('[data-houseos-dob-cake]');
 await expect(cake).toContainText('86 confirmed DOBs');await expect(cake).toContainText('Current population 103');await expect(cake).not.toContainText('%');await expect(cake).not.toContainText('17 missing');
 await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
 await expect(dialog).toContainText('3');await expect(dialog).toContainText('Identified missing DOBs');await expect(dialog).toContainText('14');await expect(dialog).toContainText('Unresolved DOB state');await expect(dialog).toContainText('Current population 103');
 await expect(dialog.getByText(/^Synthetic current guest/)).toHaveCount(3);
 value=coverage(102,false,'2026-10-03T13:01:00Z');
 await dialog.getByRole('button',{name:'Refresh DOB details'}).click();
 await expect(dialog).toContainText('Current population 102');await expect(dialog).toContainText('13');await expect(cake).toContainText('Current population 102');await expect(cake).toContainText('13 unresolved');expect(reads).toBe(2);
 await dialog.getByRole('button',{name:'Close DOB data gaps'}).click();await page.reload();await expect(cake).toContainText('Current population 102');await cake.click();await expect(dialog).toContainText('Current population 102');await expect(dialog).not.toContainText('16 missing');
});

test('Complete same-population coverage permits exact math and rejects an older detail response',async({page})=>{
 await owner(page);let value=coverage(102,true,'2026-10-03T13:10:00Z'),response=detail(value);
 await page.route('**/api/integrations/cloudbeds/guest-intelligence*',route=>route.fulfill({json:{ok:true,guestDataCoverage:value,birthdays:[],upcomingBirthdays:[]}}));
 await page.route('**/api/integrations/cloudbeds/dob-missing',route=>route.fulfill({json:response}));
 await page.goto('/operations/overview');const cake=page.locator('[data-houseos-dob-cake]');
 await expect(cake).toContainText('101/102 DOBs');await expect(cake).toContainText('99%');await expect(cake).toContainText('1 missing');await cake.click();const dialog=page.getByRole('dialog',{name:'DOB data gaps'});
 await expect(dialog).toContainText('101/102');await expect(dialog).toContainText('99% DOB coverage');
 response=detail(coverage(103,false,'2026-10-03T13:00:00Z'));await dialog.getByRole('button',{name:'Refresh DOB details'}).click();
 await expect(dialog).toContainText('Current DOB truth changed while reading');await expect(cake).toContainText('101/102 DOBs');
 response=detail(value);await dialog.getByRole('button',{name:'Refresh DOB details'}).click();await expect(dialog).toContainText('101/102');await expect(dialog).not.toContainText('changed while reading');
});
