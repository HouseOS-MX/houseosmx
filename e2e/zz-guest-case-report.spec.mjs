import {finishSafetyResponse} from './safety-fixture.mjs';
import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
import {readFile} from 'node:fs/promises';

test('Guest cases report keeps the actual closing user across refresh, role, export and reopen',async({page,browser,baseURL})=>{
 const file=process.env.HOUSEOS_E2E_SEEDED_DB;
 if(!file||!basename(dirname(file)).startsWith('houseos-e2e-')||new URL(baseURL).hostname!=='127.0.0.1')throw new Error('Requires the disposable local database.');
 const property='8335835769864192',id='REPORT-E2E-SAFETY',guest='Synthetic complaint guest';
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 async function signIn(context,response){
  expect(response.ok()).toBe(true);
  const localToken=response.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(localToken).toBeTruthy();await context.addCookies([{name:'houseos_session',value:localToken,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 }
 let auth=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic report owner',pin:'2468'}});
 if(auth.status()===409)auth=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 await signIn(page.context(),auth);
 // Use stable dated synthetic inputs; the final closure and reopening below both run through the real case API.
 await page.goto('/tools/reports');
 await expect(page.getByRole('combobox',{name:'Report type'})).toBeVisible();
 await expect.poll(async()=>!!(await (await page.request.get('/api/shared/house')).json()).state).toBe(true);
 const db=new DatabaseSync(file);
 const stored=db.prepare("SELECT state_json FROM shared_documents WHERE scope='house'").get();
 const state=JSON.parse(stored.state_json);
 state.guestCases??=[];
 expect(state.guestCases.some(row=>row.id===id)).toBe(false);
 state.guestCases.push({id,time:new Date().toISOString(),guest,category:'Safety',severity:'low',detail:'Synthetic complaint about a fixture',status:'FOLLOW_UP_PENDING',followUpStatus:'DUE',guestOwner:'Original assignee',opsOwner:'Maintenance',operationalOutcome:'RESTORED',guestOutcome:'UNKNOWN',lifecycleVersion:0});
 db.prepare("UPDATE shared_documents SET state_json=?,revision=revision+1 WHERE scope='house'").run(JSON.stringify(state));db.close();
 const staffName='Synthetic report Reception closer';
 const code=(await (await page.request.get('/api/auth/users')).json()).nextUserCode;
 const created=await page.request.post('/api/auth/users',{data:{displayName:staffName,userCode:code,pin:'7755',role:'Reception',permissions:['TOOLS_REPORTS','REPORT_GUEST_VIEW','GUEST_CASE_VIEW','GUEST_FOLLOWUP_RESOLVE'],properties:[property]}});
 expect(created.ok()).toBe(true);
 const staff=await browser.newContext({baseURL});
 try{
  await signIn(staff,await staff.request.post('/api/auth/login',{data:{userCode:code,pin:'7755'}}));
  const closed=await staff.request.post('/api/guest-care',{data:{action:'COMPLETE_FOLLOW_UP',id,expectedVersion:0,operationId:'report-e2e-close',outcome:'RECOVERED',note:'Synthetic guest confirmed completion'}});
  expect(closed.ok(),await closed.text()).toBe(true);
  const receipt=(await closed.json()).caseRecord.lifecycleHistory.at(-1);expect(receipt.actorName).toBe(staffName);
  await page.getByLabel('Report type').selectOption('GUEST_CARE');
  await page.getByLabel('Guest case start date').fill(day);await page.getByLabel('Guest case end date').fill(day);
  await page.getByLabel('Current status').selectOption('CLOSED');
  await page.getByRole('button',{name:'Generate report'}).click();
  const entry=p=>p.getByRole('row').filter({has:p.getByRole('link',{name:id,exact:true})});
  await expect(entry(page).getByText(staffName,{exact:true})).toBeVisible();
  await expect(entry(page)).not.toContainText('Original assignee');
  await page.reload();await expect(entry(page).getByText(staffName,{exact:true})).toBeVisible();
  const csv=page.waitForEvent('download');await page.getByRole('button',{name:'Download CSV'}).click();
  const downloaded=await csv;
  const content=await readFile(await downloaded.path(),'utf8');
  expect(content).toContain('"Closed by","Closing user ID"');expect(content).toContain('"'+staffName+'","'+receipt.actorId+'"');
  expect(content).not.toContain('Original assignee');
  const json=page.waitForEvent('download');await page.getByRole('button',{name:'Download JSON'}).click();
  const jsonFile=await json, exported=JSON.parse(await readFile(await jsonFile.path(),'utf8'));
  expect(exported.rows.find(row=>row.id===id)).toMatchObject({guest,closed:{by:staffName,userId:receipt.actorId}});
  expect(exported).not.toHaveProperty('sourceData');
  const viewer=await staff.newPage();await viewer.setViewportSize({width:390,height:844});await viewer.goto(page.url());
  await expect(entry(viewer).getByText(staffName,{exact:true})).toBeVisible();
  await expect(viewer.getByRole('button',{name:'Download CSV'})).toHaveCount(0);
  expect(await viewer.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  const reopened=await page.request.post('/api/guest-care',{data:{action:'REOPEN_CASE',id,expectedVersion:1,operationId:'report-e2e-reopen',note:'Synthetic guest reported a new concern'}});
  expect(reopened.ok(),await reopened.text()).toBe(true);
  await finishSafetyResponse(page,id,'Safety');
  await page.getByLabel('Current status').selectOption('OPEN');await page.getByRole('button',{name:'Generate report'}).click();
  await expect(entry(page).getByRole('cell',{name:'open',exact:true})).toBeVisible();await expect(entry(page).getByRole('cell',{name:'—',exact:true})).toHaveCount(2);
  await expect(entry(page)).toContainText('Reopened');await expect(entry(page)).toContainText(staffName);
 }finally{
  await staff.close();
  const cleanup=new DatabaseSync(file);
  try{const current=JSON.parse(cleanup.prepare("SELECT state_json FROM shared_documents WHERE scope='house'").get().state_json);
   current.guestCases=current.guestCases.filter(row=>row.id!==id);
   cleanup.prepare("UPDATE shared_documents SET state_json=?,revision=revision+1 WHERE scope='house'").run(JSON.stringify(current));
  }finally{cleanup.close();}
 }
});
