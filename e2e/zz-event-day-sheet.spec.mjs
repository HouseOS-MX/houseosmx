import {test,expect} from '@playwright/test';

const mexicoMinute=(date)=>{
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
 return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
const at=(minutes)=>mexicoMinute(new Date(Date.now()+minutes*60_000));
const cookie=(response)=>response.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];

test('Event Command projects one canonical Day Sheet and preserves role authority',async({page,browser,baseURL})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const ownerToken=cookie(login);expect(ownerToken).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:ownerToken,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 const read=async(request=page.request)=>{const r=await request.get('/api/shared/tools');expect(r.ok()).toBe(true);return r.json()};
 await page.goto('/tools/events');
 await expect.poll(async()=>Boolean((await read()).state)).toBe(true);
 const before=await read(),id='EVENT-E2E-DAY-SHEET';
 const start=at(-180),end=at(180);
 const event={id,title:'Synthetic Day Sheet acceptance',type:'EVENT',date:start.slice(0,10),start:start.slice(11),end:end.slice(11),location:'Synthetic rooftop',owner:'Synthetic event lead',status:'PUBLISHED',guestFacing:false};
 const work=[
  {id:'day-done',department:'Operations',task:'Open event floor',owner:'Opening lead',status:'DONE',phase:'BEFORE',scheduledAt:at(-120),evidence:'Opening checklist'},
  {id:'day-overdue',department:'Bar',task:'Confirm opening stock',owner:'Bar lead',status:'OPEN',phase:'BEFORE',scheduledAt:at(-90)},
  {id:'day-now',department:'Activities',task:'Run guest welcome and explain the full operating outcome without truncation',owner:'Event lead',workstream:'Guest arrival',workstreamOwner:'Operations manager',status:'OPEN',phase:'DURING',scheduledAt:at(-5)},
  {id:'day-blocked',department:'Marketing',task:'Publish live recap',owner:'Content lead',status:'OPEN',phase:'DURING',scheduledAt:at(30),dependencyIds:['day-now'],dependencyImpact:'Cannot publish until welcome is confirmed'},
  {id:'day-later',department:'Security',task:'Prepare quiet-hours handover',owner:'Night lead',status:'OPEN',phase:'DURING',scheduledAt:at(60)},
  {id:'day-unassigned',department:'Cleaning',task:'Check bathroom recovery',status:'OPEN',phase:'DURING',scheduledAt:at(75)},
  {id:'day-close',department:'Operations',task:'Reset rooftop and close the activity',owner:'Closing lead',status:'OPEN',phase:'AFTER',scheduledAt:at(120)},
  {id:'day-unscheduled',department:'Management',task:'Confirm supplier follow-up',status:'OPEN',phase:'AFTER'},
 ];
 const plan={id:'PLAN-E2E-DAY-SHEET',eventId:id,status:'PUBLISHED',intention:'Operate a safe hosted event',guestPromise:'A welcoming shared night',propertyExpression:'Personal Apapacho hosting',antiStandards:['A generic nightclub'],decisionRules:['Pause admission at safe capacity'],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:work,successMeasures:[{id:'target',name:'Attendance',unit:'guests',target:40,explanation:'',successThreshold:'At least 40'}]};
 const nextState={...before.state,calendarEvents:[...before.state.calendarEvents.filter(x=>x.id!==id),event],eventPlans:[...before.state.eventPlans.filter(x=>x.eventId!==id),plan]};
 const seeded=await page.request.put('/api/shared/tools',{data:{expectedRevision:before.revision,state:nextState}});expect(seeded.ok(),await seeded.text()).toBe(true);
 try{
 await page.goto(`/operations/events/${id}`);
 const sheet=page.getByRole('region',{name:'Event Day Sheet'});
 await expect(sheet).toBeVisible();
 await expect(sheet.locator('.event-day-action strong')).toHaveText(work.map(x=>x.task));
 await expect(sheet.locator('.event-day-badge')).toHaveText(['Completed','Overdue · unresolved','Now','Blocked','Upcoming','Upcoming','Upcoming','Unscheduled']);
 await expect(sheet.locator('.board-focus > div').first()).toContainText('Run guest welcome');
 await expect(sheet.locator('.board-focus > div').nth(1)).toContainText('Publish live recap');
 await expect(sheet.getByRole('article',{name:'Day Sheet action Publish live recap'})).toContainText('Waiting: Run guest welcome');
 await expect(sheet.getByText('Unassigned',{exact:true})).toHaveCount(2);
 await expect(sheet.getByText('Confirm supplier follow-up')).toBeVisible();
 await expect(sheet).not.toContainText('Attendance');
 await expect(sheet).not.toContainText('At least 40');
 await page.locator('#event-brief > summary').click();
 await expect(page.getByRole('region',{name:'Event overview'})).not.toContainText('Attendance');
 await expect(page.getByRole('region',{name:'Approved execution brief'})).not.toContainText('Confirm opening stock');
 await expect(page.getByRole('region',{name:'Event results'})).toContainText('Attendance');
 for(const width of [1440,1024,768,390]){
  await page.setViewportSize({width,height:900});await sheet.scrollIntoViewIfNeeded();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`no horizontal overflow at ${width}px`).toBe(true);
  const row=sheet.getByRole('article',{name:/^Day Sheet action Run guest welcome/});
  expect((await row.boundingBox()).width).toBeLessThanOrEqual(width);
 }
 await page.setViewportSize({width:1440,height:900});
 let writeCount=0;page.on('request',request=>{if(request.method()==='PATCH'&&request.url().includes('/api/events/'))writeCount++});
 await sheet.getByRole('article',{name:/^Day Sheet action Run guest welcome/}).locator('summary').click();
 await sheet.getByLabel(/Update status for Run guest welcome/).selectOption('DONE');
 await sheet.getByLabel(/Operational observation for Run guest welcome/).fill('Welcome completed at the live checkpoint.');
 await sheet.getByRole('article',{name:/^Day Sheet action Run guest welcome/}).getByRole('button',{name:'Save action update'}).click();
 await expect(page.getByRole('status').filter({hasText:'Action update saved'})).toBeVisible();
 await expect.poll(async()=>((await read()).state.eventPlans.find(x=>x.eventId===id).departmentWork.find(x=>x.id==='day-now').status)).toBe('DONE');
 expect((await read()).state.eventPlans.find(x=>x.eventId===id).departmentWork.find(x=>x.id==='day-now')).toMatchObject({observation:'Welcome completed at the live checkpoint.',observedBy:'E2E Owner'});
 expect(writeCount).toBe(1);
 expect((await read()).state.eventPlans.find(x=>x.eventId===id).departmentWork).toHaveLength(work.length);
 await page.reload();
 await expect(sheet.getByRole('article',{name:/^Day Sheet action Run guest welcome/}).getByLabel(/Update status/)).toHaveValue('DONE');
 await expect(sheet.getByRole('article',{name:/^Day Sheet action Run guest welcome/}).getByLabel(/Operational observation/)).toHaveValue('Welcome completed at the live checkpoint.');
 await expect(sheet.getByRole('article',{name:'Day Sheet action Publish live recap'}).getByText('Upcoming',{exact:true})).toBeVisible();

 const blockedAction=sheet.getByRole('article',{name:'Day Sheet action Prepare quiet-hours handover'});
 await blockedAction.locator('summary').click();
 await blockedAction.getByLabel(/Update status/).selectOption('BLOCKED');
 await expect(blockedAction.getByLabel(/Blocked reason/)).toBeVisible();
 await blockedAction.getByRole('button',{name:'Save action update'}).click();
 await expect(page.getByText('Blocked actions require a reason.',{exact:true})).toBeVisible();
 await blockedAction.getByLabel(/Blocked reason/).fill('Night lead has not arrived.');
 await blockedAction.getByRole('button',{name:'Save action update'}).click();
 await expect(page.getByRole('status').filter({hasText:'Action update saved'})).toBeVisible();
 await page.reload();
 await expect(sheet.getByRole('article',{name:'Day Sheet action Prepare quiet-hours handover'}).getByLabel(/Update status/)).toHaveValue('BLOCKED');
 await expect(sheet.getByRole('article',{name:'Day Sheet action Prepare quiet-hours handover'}).getByLabel(/Blocked reason/)).toHaveValue('Night lead has not arrived.');

 const users=[{displayName:'Synthetic Day Sheet Reception',userCode:'85',pin:'7755',role:'Reception',properties:['8335835769864192']}];
 for(const user of users){const made=await page.request.post('/api/auth/users',{data:user});expect(made.ok(),await made.text()).toBe(true)}
 const readerContext=await browser.newContext({baseURL});
 try{
  const reader=await readerContext.newPage();
  const readerLogin=await reader.request.post('/api/auth/login',{data:{userCode:'85',pin:'7755'}});expect(readerLogin.ok()).toBe(true);
  await readerContext.addCookies([{name:'houseos_session',value:cookie(readerLogin),url:baseURL,httpOnly:true,sameSite:'Lax'}]);
  await reader.goto(`/operations/events/${id}`);const readerSheet=reader.getByRole('region',{name:'Event Day Sheet'});await expect(readerSheet).toContainText('Prepare quiet-hours handover');await expect(readerSheet.locator('select')).toHaveCount(0);await reader.reload();await expect(readerSheet.getByRole('article',{name:/^Day Sheet action Run guest welcome/})).toContainText('DONE');
  const current=await read(),denied=await reader.request.put('/api/shared/tools',{data:{expectedRevision:current.revision,state:current.state}});expect(denied.status()).toBe(403);
 }finally{await readerContext.close()}
 }finally{
  const current=await read();
  // Hydration may add other Tools collections during a shift. Keep their exact values.
  const addedCollections=Object.fromEntries(Object.entries(current.state).filter(([key])=>!(key in before.state)));
  const restoredState={...addedCollections,...before.state};
  const cleanupPlan={...plan,status:'DRAFT',departmentWork:work.map(row=>({...row,status:'OPEN',evidence:undefined,observation:undefined,observedBy:undefined,blockedReason:undefined}))};
  const staged=await page.request.put('/api/shared/tools',{data:{expectedRevision:current.revision,state:{...restoredState,calendarEvents:[...before.state.calendarEvents.filter(row=>row.id!==id),{...event,status:'DRAFT'}],eventPlans:[...before.state.eventPlans.filter(row=>row.eventId!==id),cleanupPlan]}}});
  expect(staged.ok(),await staged.text()).toBe(true);
  const removed=await page.request.post(`/api/events/${id}/brief-lifecycle`,{data:{action:'DELETE_DRAFT'}});
  expect(removed.ok(),await removed.text()).toBe(true);
  const latest=await read();
  const restored=await page.request.put('/api/shared/tools',{data:{expectedRevision:latest.revision,state:restoredState}});
  expect(restored.ok(),await restored.text()).toBe(true);
  const after=await read();
  expect(after.state).toEqual(restoredState);
  expect(Object.fromEntries(Object.keys(before.state).map(key=>[key,after.state[key]]))).toEqual(before.state);
  expect(after.state.calendarEvents.some(row=>row.id===id||row.title==='Synthetic Day Sheet acceptance')).toBe(false);
 }
});
