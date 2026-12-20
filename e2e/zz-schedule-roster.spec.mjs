import {scheduleFixture,completeSchedule} from './schedule-fixture.mjs';
import {checkUsableScreenBytes,measureBrowserStep} from './measure-browser-step.mjs';
import {test,expect} from "@playwright/test";

const owner={userCode:"01",pin:"2468"};
async function login(page){let response=await page.request.post("/api/auth/login",{data:owner});if(!response.ok())response=await page.request.post("/api/auth/bootstrap",{data:{displayName:"E2E Owner",pin:owner.pin}});expect(response.ok()).toBeTruthy();const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);}
async function shared(page){const response=await page.request.get("/api/shared/tools");expect(response.ok()).toBeTruthy();return response.json();}

test('current responsibility roster persists edits, publishes only the selected week and remains usable on mobile',async({page,browser,baseURL})=>{
 await page.setViewportSize({width:1440,height:1000});await login(page);
 const fixture=scheduleFixture('E2E-ROSTER',2,true),{week,missing}=fixture;
 await page.goto('/tools/schedule');await expect(page.getByRole('heading',{name:'House schedule',exact:true})).toBeVisible();
 await checkUsableScreenBytes(page,'Schedule');
 await page.getByRole('button',{name:'Next →',exact:true}).click();await page.getByRole('button',{name:'Next →',exact:true}).click();
 await page.getByRole('button',{name:'Share with team',exact:true}).click();
 await expect(page.getByLabel('Publish validation')).not.toContainText('Required coverage and assignment integrity pass.');
 expect((await shared(page)).state.schedulePublications[week].status).toBe('DRAFT');
 await completeSchedule(page,fixture);
 await expect(page.getByRole('status').filter({hasText:'Assigned · saved'})).toBeVisible();
 const readRow=async()=>(await shared(page)).state.scheduleAssignments.find(row=>row.date===missing.date&&row.personId===missing.personId&&row.position===missing.position);
 const saved=await readRow();expect(saved).toMatchObject({date:missing.date,start:'07:00',end:'14:00',location:'Apapacho',status:'DRAFT'});
 await page.getByRole('button',{name:'Adjust '+missing.position+' '+missing.date+' times',exact:true}).click();
 const end=page.getByLabel(missing.position+' '+missing.date+' end',{exact:true});await end.fill('13:30');
 await page.reload();await expect(end).toHaveValue('13:30');
 expect((await readRow()).end).toBe('14:00');
 await end.focus();
 const receiptResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/schedule'&&response.request().method()==='PATCH');
 const verifiedShift=page.waitForResponse(response=>{
  const url=new URL(response.url());
  return url.pathname==='/api/schedule'&&url.searchParams.get('assignment')===saved.id&&response.request().method()==='GET';
 });
 const [savedResponse,checkedResponse]=await Promise.all([receiptResponse,verifiedShift,measureBrowserStep('Shift end-time edit to saved feedback',async()=>{
  await page.getByRole('button',{name:'Save shift',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Occurrence times saved.'})).toBeVisible();
 })]);
 expect(savedResponse.ok()).toBe(true);
 const revisionBeforeRetry=(await shared(page)).revision;
 const duplicate=await page.request.patch('/api/schedule',{data:savedResponse.request().postDataJSON()});
 expect(duplicate.ok()||duplicate.status()===409).toBe(true);
 expect((await shared(page)).revision).toBe(revisionBeforeRetry);
 expect(checkedResponse.ok()).toBe(true);
 const [receipt,proof]=await Promise.all([savedResponse.json(),checkedResponse.json()]);
 expect(receipt.shiftMutation).toMatchObject({id:saved.id,completeOneShift:true,revision:proof.revision});
 expect(proof).toMatchObject({scope:'tools:assignment',complete:true,hours:{weekId:receipt.shiftMutation.hours.weekId,key:receipt.shiftMutation.hours.key,value:{end:'13:30'}}});
 expect(proof.state.scheduleAssignments).toHaveLength(1);
 expect(proof.state.scheduleAssignments[0]).toMatchObject({id:saved.id,start:'07:00',end:'13:30'});
 await expect.poll(async()=>(await readRow()).end).toBe('13:30');await page.reload();await page.getByRole('button',{name:'Next →',exact:true}).click();await page.getByRole('button',{name:'Next →',exact:true}).click();
 await expect(page.getByRole('button',{name:'Adjust '+missing.position+' '+missing.date+' times',exact:true})).toHaveText('07:00–13:30');
 await page.getByRole('button',{name:'Share with team',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Schedule shared with team.'})).toBeVisible();
 expect((await shared(page)).state.schedulePublications[week].status).toBe('PUBLISHED');
 await page.getByRole('button',{name:'By person',exact:true}).click();await expect(page.getByRole('region',{name:'People schedule',exact:true})).toContainText(missing.person);
 const departments=page.getByRole('navigation',{name:'Schedule departments'});await departments.getByRole('button',{name:'Bar',exact:true}).click();await expect(page.getByRole('region',{name:'People schedule',exact:true})).not.toContainText(missing.person);
 await departments.getByRole('button',{name:'Front Desk',exact:true}).click();await expect(page.getByRole('region',{name:'People schedule',exact:true})).toContainText(missing.person);
 for(const width of [1024,768,390]){await page.setViewportSize({width,height:900});await expect(page.getByRole('region',{name:'People schedule',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);}
 await page.reload();await page.getByRole('button',{name:'Next →',exact:true}).click();await page.getByRole('button',{name:'Next →',exact:true}).click();expect(await readRow()).toMatchObject({id:saved.id,date:missing.date,start:'07:00',end:'13:30',location:'Apapacho',status:'PUBLISHED'});
 const final=await shared(page);expect(final.state.people.find(person=>person.id===missing.personId)).toMatchObject({primaryFunction:'Night',functions:['Night']});expect(final.state.scheduleAssignments.filter(row=>row.date<week||row.date>new Date(Date.parse(week+'T12:00:00Z')+6*86400000).toISOString().slice(0,10))).toEqual(fixture.beforeOtherWeeks);
 const created=await page.request.post('/api/auth/users',{data:{displayName:'Synthetic roster reader',userCode:'92',pin:'8652',role:'Reception',permissions:['SCHEDULE_PROPERTY_VIEW'],properties:['8335835769864192']}});
 expect(created.ok()).toBe(true);
 const context=await browser.newContext({baseURL});
 try{
  const reader=await context.newPage();
  const signed=await reader.request.post('/api/auth/login',{data:{userCode:'92',pin:'8652'}});
  expect(signed.ok()).toBe(true);
  const token=signed.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token).toBeTruthy();
  await context.addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
  await reader.goto('/tools/schedule');
  for(let i=0;i<2;i++)await reader.getByRole('button',{name:'Next →',exact:true}).click();
  await reader.getByRole('button',{name:'By person',exact:true}).click();
  const person=reader.getByRole('region',{name:'People schedule'}).getByRole('row').filter({has:reader.getByRole('rowheader').getByText(missing.person,{exact:true})});
  await expect(person).toContainText('07:00–13:30');
  await expect(reader.getByRole('button',{name:'Share with team',exact:true})).toHaveCount(0);
 }finally{await context.close()}
 await page.getByRole('button',{name:'Next →',exact:true}).click();await expect(page.getByRole('button',{name:'Share with team',exact:true})).toBeVisible();expect((await shared(page)).state.schedulePublications[week].status).toBe('PUBLISHED');
});
