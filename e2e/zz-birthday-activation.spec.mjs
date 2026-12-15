import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';

test('Birthday history is distinct and action evidence survives refresh and another role',async({page,browser})=>{
 const file=process.env.HOUSEOS_E2E_SEEDED_DB;
 if(!file||!basename(dirname(file)).startsWith('houseos-e2e-'))throw new Error('Local disposable database required');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Birthday Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()["set-cookie"]?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
 const stamp=new Date().toISOString(),date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const guest={reservationID:'E2E-P7-R',guestID:'E2E-P7-G',guestName:'E2E Birthday Guest',birthdayDate:date,birthdayInDays:0,status:'checked_in',checkIn:date,checkOut:date};
 const key='E2E-P7-R:E2E-P7-G',record={key,kind:'BIRTHDAY',...guest,operatingDate:date,createdAt:stamp,status:'OBSERVING',observations:[],personalizationRetention:'ALLOWED',activationRequirementId:'E2E-P7-OVERALL'};
 const historical={key:'E2E-P7-H:E2E-P7-HG',kind:'BIRTHDAY',reservationID:'E2E-P7-H',guestID:'E2E-P7-HG',guestName:'E2E Historical Birthday',birthdayDate:'2026-09-20',operatingDate:'2026-09-21',createdAt:'2026-09-21T15:00:00Z',status:'LATE_DISCOVERY',observations:[],personalizationRetention:'ALLOWED',completion:{disposition:'LATE_DISCOVERY',completedAt:'2026-09-21T15:00:00Z',completedBy:'SYSTEM',lateDiscovery:{discovery:{guestIdentity:'E2E-P7-HG',stayIdentity:'E2E-P7-H',birthdayDate:'2026-09-20',firstKnownAt:'2026-09-21T15:00:00Z',evidenceRef:'synthetic-history',firstDiscoveryEstablished:true},actionableWindowEnd:'2026-09-21T05:59:59Z',sourceEvidenceRef:'synthetic-history'}}};
 const db=new DatabaseSync(file);const prior=db.prepare('SELECT * FROM shared_documents WHERE scope=?').get('guest-moments');
 db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)').run('guest-moments',JSON.stringify({[key]:record,[historical.key]:historical}),stamp,'E2E P7');
 db.prepare('INSERT OR REPLACE INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)').run('canonical:8335835769864192:guests-current-v5',JSON.stringify({schemaVersion:1,domain:'guests-current-v5',source:'SYNTHETIC_CI',propertyId:'8335835769864192',syncedAt:stamp,serviceDate:date,data:{date,asOf:stamp,guests:[],upcomingBirthdays:[]},attempts:1}),stamp,'E2E P7');db.close();
 // Only provider display data is synthetic; Guest Moment actions use the real server and durable store.
 const provider=async p=>p.route('**/api/integrations/cloudbeds/guest-intelligence*',r=>r.fulfill({json:{ok:true,date,guests:[guest],birthdays:[guest],upcomingBirthdays:[guest],birthdayHorizonDays:7,dobSync:{status:'COMPLETE',lastConfirmedAt:stamp,horizonConfirmedAt:stamp,todayCheck:{date,lastAttemptAt:stamp,confirmedAt:stamp,status:'COMPLETE',partialCoverage:false},quality:{birthdays:{status:'COMPLETE',populationComplete:true,unresolved:0}}}}}));
 try{
  await provider(page);await page.goto('/app');
  await expect(page.getByRole('heading',{name:'Guest Moments',exact:true})).toBeVisible();
  await page.getByText(/Retained \/ history ·/).click();
  await expect(page.getByText('Birthday identified after the actionable window ended.')).toBeVisible();
  await expect(page.getByText(/E2E Historical Birthday.*Late discovery/)).toBeVisible();
  const denied=await page.request.post('/api/guest-moments',{data:{action:'PREFERS_NO_ATTENTION',key}});expect(denied.status()).toBe(409);
  await page.getByRole('button',{name:'Prefers no attention',exact:true}).click();await page.getByRole('button',{name:'Confirm no attention',exact:true}).click();
  await expect(page.getByText('Guest preference recorded. No birthday attention required.')).toBeVisible();
  expect((await (await page.request.get('/api/guest-moments')).json()).state[key].completion).toMatchObject({recognitionRecorded:true,preference:'NO_ATTENTION',disposition:'PREFERS_NO_ATTENTION'});
  await page.reload();await expect(page.getByText('PREFERS NO ATTENTION',{exact:true}).first()).toBeVisible();
  const created=await page.request.post('/api/auth/users',{data:{displayName:'E2E P7 Reception',userCode:'83',pin:'7755',role:'Reception',permissions:'ROLE_DEFAULT',properties:['8335835769864192']}});expect(created.ok(),await created.text()).toBe(true);
  const context=await browser.newContext();const other=await context.newPage();await provider(other);
  const otherLogin=await other.request.post('/api/auth/login',{data:{userCode:'83',pin:'7755'}});expect(otherLogin.ok()).toBe(true);const otherToken=otherLogin.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];await context.addCookies([{name:'houseos_session',value:otherToken,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  await other.goto('/app');await expect(other.getByText('PREFERS NO ATTENTION',{exact:true}).first()).toBeVisible();
  await other.getByText(/Retained \/ history ·/).click();await expect(other.getByText(/E2E Historical Birthday.*Late discovery/)).toBeVisible();
  expect((await other.request.post('/api/system/three-s-birthday-activation',{data:{mode:'APPLY',reviewToken:'not-authorized'}})).status()).toBe(403);
  await context.close();
 }finally{const cleanup=new DatabaseSync(file);if(prior)cleanup.prepare('UPDATE shared_documents SET revision=?,state_json=?,updated_at=?,updated_by=? WHERE scope=?').run(prior.revision,prior.state_json,prior.updated_at,prior.updated_by,'guest-moments');else cleanup.prepare('DELETE FROM shared_documents WHERE scope=?').run('guest-moments');cleanup.close();}
});

