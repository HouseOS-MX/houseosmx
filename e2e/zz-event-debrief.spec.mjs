import {test,expect} from '@playwright/test';
import {checkUsableScreenBytes,measureBrowserStep} from './measure-browser-step.mjs';

test('Event Command keeps structured debrief on its occurrence and preserves Standard governance',async({page,browser})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Debrief Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 const read=async()=>{const response=await page.request.get('/api/shared/tools');expect(response.ok()).toBe(true);return response.json()};
 const before=await read(),seriesId='SERIES-E2E-DEBRIEF',priorId='ACT-series-e2e-debrief-2026-09-18',currentId='ACT-series-e2e-debrief-2026-09-25',eventId='EVENT-E2E-DEBRIEF',personId='PERSON-E2E-DEBRIEF';
 const standard=id=>({id,title:'E2E Debrief Standard',area:'Activities',version:id.endsWith('V2')?2:1,status:'PUBLISHED',owner:'Management',intent:'Preserve governed learning',criteria:[],evidence:'Event Command',verifier:'Management',frequency:'Weekly',failureResponse:'Review',changeNote:id.endsWith('V2')?'v2':'v1',activityDefinition:{activityKey:'e2e-debrief',title:'E2E Debrief Activity',start:'20:00',end:'22:00',location:'E2E Rooftop',owner:'Activities',intention:'Host with care',guestPromise:'A welcoming activity',successMeasures:[{id:'attendance',name:'Attendance',unit:'guests',metric:'manual',target:id.endsWith('V2')?50:40,explanation:''}],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:''}});
 const priorEvent={id:priorId,title:'E2E Debrief Activity',type:'ACTIVITY',date:'2026-09-18',start:'20:00',end:'22:00',location:'E2E Rooftop',owner:'Activities',status:'PUBLISHED',guestFacing:true,recurrenceSeriesId:seriesId,recurrenceDate:'2026-09-18',activityStandardId:'STD-E2E-DEBRIEF-V1',activityStandardVersion:1};
 const recurrence={id:seriesId,activityKey:'e2e-debrief',title:'E2E Debrief Activity',frequency:'WEEKLY',weekday:5,startDate:'2026-09-18',endDate:'2026-09-25',active:false,skippedDates:[],activityStandardId:'STD-E2E-DEBRIEF-V1',activityStandardVersion:1,createdAt:new Date().toISOString(),createdBy:'E2E Owner',updatedAt:new Date().toISOString(),updatedBy:'E2E Owner'};
 const currentEvent={...priorEvent,id:currentId,date:'2026-09-25',recurrenceDate:'2026-09-25'};
 const plainEvent={id:eventId,title:'E2E One-time Event',type:'EVENT',date:'2026-09-26',start:'19:00',end:'21:00',location:'E2E',owner:'Management',status:'PUBLISHED',guestFacing:false};
 const priorPlan={id:`plan-${priorId}`,eventId:priorId,status:'PUBLISHED',intention:'Prior',guestPromise:'Prior',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',activityStandardId:'STD-E2E-DEBRIEF-V1',activityStandardVersion:1,debrief:{worked:'Prior warm welcome',improve:'Prior setup gap',surprised:'Prior surprise',nextChange:'Prior next change',improvementOwner:'E2E Debrief Owner',improvementOwnerId:personId,standardRevisionNeeded:false,standardRevision:''}};
 const currentPlan={id:`plan-${currentId}`,eventId:currentId,status:'PUBLISHED',intention:'Current',guestPromise:'Current',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',activityStandardId:'STD-E2E-DEBRIEF-V1',activityStandardVersion:1,successMeasures:[{id:'attendance',name:'Attendance',unit:'guests',metric:'manual',target:40,actual:35,explanation:'Result remains separate'}]};
 const plainPlan={id:`plan-${eventId}`,eventId,status:'PUBLISHED',intention:'One-time',guestPromise:'One-time',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:''};
 const seededState={...before.state,people:[...before.state.people.filter(row=>row.id!==personId),{id:personId,name:'E2E Debrief Owner',primaryFunction:'Activities',functions:['Activities'],phone:'',active:true}],calendarEvents:[...before.state.calendarEvents.filter(row=>![priorId,currentId,eventId].includes(row.id)),priorEvent,currentEvent,plainEvent],eventPlans:[...before.state.eventPlans.filter(row=>![priorId,currentId,eventId].includes(row.eventId)),priorPlan,currentPlan,plainPlan],standards:[...before.state.standards.filter(row=>!row.id.startsWith('STD-E2E-DEBRIEF-')),standard('STD-E2E-DEBRIEF-V2'),standard('STD-E2E-DEBRIEF-V1')]};
 seededState.activityRecurrenceSeries=[...(before.state.activityRecurrenceSeries||[]).filter(row=>row.id!==seriesId),recurrence];
 const seeded=await page.request.put('/api/shared/tools',{data:{expectedRevision:before.revision,state:seededState}});expect(seeded.ok(),await seeded.text()).toBe(true);
 const results=page.getByRole('region',{name:'Event results'});
 const commandPath='/api/events/'+currentId+'/command';
 const isContext=url=>url.pathname===commandPath&&url.searchParams.get('view')==='brief-context';
 const isHistory=url=>url.pathname===commandPath&&url.searchParams.get('view')==='history';
 let historyReads=0;
 page.on('request',request=>{if(isHistory(new URL(request.url())))historyReads++});
 const releaseContext=Promise.withResolvers();
 let contextStarted=false;
 await page.route(isContext,async route=>{
  contextStarted=true;
  await releaseContext.promise;
  await route.continue();
 });
 try{
  await page.goto(`/operations/events/${currentId}`,{waitUntil:'domcontentloaded'});
  await expect.poll(()=>contextStarted).toBe(true);
  await results.getByLabel('What worked?').fill('Hosts introduced every guest');
  await checkUsableScreenBytes(page,'Brief');
  const contextArrived=page.waitForResponse(response=>isContext(new URL(response.url())));
  releaseContext.resolve();
  expect((await contextArrived).ok()).toBe(true);
 }finally{releaseContext.resolve()}
 await page.unroute(isContext);
 await expect(results.getByRole('complementary',{name:'Prior occurrence learning'})).toContainText('Prior warm welcome');
 await expect(results.getByLabel('What worked?')).toHaveValue('Hosts introduced every guest');
 expect(historyReads).toBe(0);
 const historyResponse=page.waitForResponse(response=>isHistory(new URL(response.url())));
 await page.getByRole('button',{name:'Load operational history',exact:true}).click();
 expect((await historyResponse).ok()).toBe(true);
 expect(historyReads).toBe(1);
 await expect(results.getByLabel('What worked?')).toHaveValue('Hosts introduced every guest');
 await results.getByLabel('What needs improvement?').fill('Open setup thirty minutes earlier');
 await results.getByLabel('What surprised us?').fill('Late arrivals joined quickly');
 await results.getByLabel('What should change next time?').fill('Move the welcome point');
 await results.getByLabel('Improvement owner').selectOption(personId);
 await results.getByLabel('Standard revision needed').check();
 await results.getByLabel('Standard revision review note').fill('Review the arrival sequence');
 // Hold only the browser acknowledgement. The normal application route still
 // performs the actual combined save against the disposable test database.
 const commandRoute='**/api/events/'+currentId+'/command';
 const confirmation=Promise.withResolvers();
 let saveRequests=0;
 const confirmationReads=[];
 page.on('response',response=>{
  const url=new URL(response.url());
  if(url.pathname==='/api/events/'+currentId+'/command'&&url.searchParams.get('view')==='save-confirmation')confirmationReads.push(response.status());
 });
 await page.route(commandRoute,async route=>{
  if(route.request().method()!=='PATCH')return route.continue();
  saveRequests++;
  const response=await route.fetch();
  await confirmation.promise;
  await route.fulfill({response});
 });
 try{
  await page.getByRole('button',{name:'Save event results'}).click();
  await expect.poll(()=>saveRequests).toBe(1);
  await expect(page.getByRole('button',{name:/^Saving/i})).toBeDisabled();
  await expect(results.getByLabel('What worked?')).toHaveValue('Hosts introduced every guest');
 }finally{confirmation.resolve()}
 await expect(page.getByRole('status').filter({hasText:'Results saved'})).toBeVisible();
 expect(saveRequests).toBe(1);
 expect(confirmationReads).toEqual([200]);
 await page.unroute(commandRoute);
 let saved=(await read()).state;
 const savedPlan=saved.eventPlans.find(row=>row.eventId===currentId);
 expect(savedPlan.debrief).toMatchObject({worked:'Hosts introduced every guest',improve:'Open setup thirty minutes earlier',surprised:'Late arrivals joined quickly',nextChange:'Move the welcome point',improvementOwner:'E2E Debrief Owner',improvementOwnerId:personId,standardRevisionNeeded:true,standardRevision:'Review the arrival sequence'});
 expect(savedPlan.successMeasures[0]).toMatchObject({target:40,actual:35,explanation:'Result remains separate'});
 expect(saved.standards.find(row=>row.id==='STD-E2E-DEBRIEF-V1').activityDefinition.successMeasures[0].target).toBe(40);
 expect(saved.standards.find(row=>row.id==='STD-E2E-DEBRIEF-V2').activityDefinition.successMeasures[0].target).toBe(50);
 expect(savedPlan.activityStandardVersion).toBe(1);
 await measureBrowserStep('Brief reopen to saved debrief visible',async()=>{
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(results.getByLabel('What worked?')).toHaveValue('Hosts introduced every guest');
 });
 await expect(results.getByLabel('Improvement owner')).toHaveValue(personId);
 await expect(results.getByLabel('Standard revision needed')).toBeChecked();
 // The server commits, but the operator loses both the reply and the first
 // confirmation read. Reopening must recover that submission without a write.
 const recoveryText='A second host will prepare the welcome point';
 const proofRoute=commandRoute+'?view=save-confirmation*';
 let committedStatus;
 let recoveryWrites=0;
 await page.route(commandRoute,async route=>{
  if(route.request().method()!=='PATCH')return route.continue();
  recoveryWrites++;
  committedStatus=(await route.fetch()).status();
  await route.abort('failed');
 });
 await page.route(proofRoute,route=>route.fulfill({status:503,json:{ok:false}}));
 await results.getByLabel('What needs improvement?').fill(recoveryText);
 await page.getByRole('button',{name:'Save event results'}).click();
 const checkSave=page.getByRole('button',{name:'Check whether it saved'});
 await expect(checkSave).toBeEnabled();
 expect(committedStatus).toBe(200);
 await expect(page.getByRole('button',{name:'Save event results'})).toBeDisabled();
 await expect(results.getByLabel('What needs improvement?')).toHaveValue(recoveryText);
 await page.unroute(proofRoute);
 await page.reload();
 await expect(checkSave).toBeEnabled();
 await measureBrowserStep('Brief check original submission to confirmed feedback',async()=>{
  await checkSave.click();
  await expect(page.getByRole('status').filter({hasText:'Canonical readback confirmed'})).toBeVisible();
 });
 expect(recoveryWrites).toBe(1);
 expect((await read()).state.eventPlans.find(row=>row.id===currentPlan.id).debrief.improve).toBe(recoveryText);
 await page.unroute(commandRoute);
 await page.goto(`/operations/events/${eventId}`);
 await expect(page.getByRole('region',{name:'Event results'}).getByLabel('Standard revision needed')).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Event results'})).toContainText('Standard revision review applies only to Activities');
 const user=await page.request.post('/api/auth/users',{data:{displayName:'E2E Debrief Reception',userCode:'86',pin:'7755',role:'Reception',permissions:['EVENTS_VIEW','HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']}});expect(user.ok(),await user.text()).toBe(true);
 const readerContext=await browser.newContext({baseURL:test.info().project.use.baseURL});
 try{
  const reader=await readerContext.newPage();const signed=await reader.request.post('/api/auth/login',{data:{userCode:'86',pin:'7755'}});expect(signed.ok()).toBe(true);
  const readerToken=signed.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(readerToken).toBeTruthy();await readerContext.addCookies([{name:'houseos_session',value:readerToken,url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  await reader.goto(`/operations/events/${currentId}`);const readerResults=reader.getByRole('region',{name:'Event results'});await expect(readerResults).toContainText('Hosts introduced every guest');await expect(readerResults).toContainText('Review the arrival sequence');await expect(reader.getByRole('button',{name:'Save event results'})).toHaveCount(0);await reader.reload();await expect(readerResults).toContainText('Move the welcome point');
  expect((await reader.request.put('/api/shared/tools',{data:{expectedRevision:(await read()).revision,state:(await read()).state}})).status()).toBe(403);
 }finally{await readerContext.close()}
});
