import {test,expect} from '@playwright/test';

test('optional Event Command Notes save and reopen without changing the structured brief or access',async({page,browser},testInfo)=>{
 const origin=testInfo.project.use.baseURL;
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Notes Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 const read=async()=>{const r=await page.request.get('/api/shared/tools');expect(r.ok()).toBe(true);return r.json()};
 const before=await read(),id='EVENT-E2E-OPTIONAL-NOTES',planId='PLAN-E2E-OPTIONAL-NOTES';
 const event={id,title:'Synthetic optional Notes brief',type:'EVENT',status:'PUBLISHED',date:'2026-11-27',start:'20:00',end:'22:00',owner:'Management',location:'Synthetic only',guestFacing:false};
 const plan={id:planId,eventId:id,status:'PUBLISHED',intention:'Keep structured planning',guestPromise:'Keep the promise',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Separate planning notes',performance:{},successMeasures:[]};
 const seed={...before.state,calendarEvents:[...before.state.calendarEvents,event],eventPlans:[...before.state.eventPlans,plan]};
 const seeded=await page.request.put('/api/shared/tools',{data:{expectedRevision:before.revision,state:seed}});expect(seeded.ok(),await seeded.text()).toBe(true);const seedStored=(await read()).state;
 await page.goto(`/operations/events/${id}`);const results=page.getByRole('region',{name:'Event results'}),notes=results.getByLabel('Notes',{exact:true});
 await expect(notes).toHaveValue('');await expect(notes).not.toHaveAttribute('required','');
 const lastQuestion=results.getByLabel('What should change next time?',{exact:true});expect((await notes.boundingBox()).y).toBeGreaterThan((await lastQuestion.boundingBox()).y);
 await results.getByLabel('What worked?',{exact:true}).fill('Synthetic legacy brief update');
 await page.getByRole('button',{name:'Save debrief only',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Debrief saved.'})).toBeVisible();
 await page.reload();await expect(notes).toHaveValue('');await expect(results.getByLabel('What worked?',{exact:true})).toHaveValue('Synthetic legacy brief update');
 const text='Synthetic Notes — additional details\nSecond line & <plain text>.';
 await notes.fill(text);let writes=0;page.on('request',r=>{if(new URL(r.url()).pathname===`/api/events/${id}/command`&&r.method()==='PATCH')writes++});
 await page.getByRole('button',{name:'Save event results',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Results saved. Debrief saved. Canonical readback confirmed'})).toBeVisible();expect(writes).toBe(1);
 let saved=(await read()).state,persisted=saved.eventPlans.find(p=>p.id===planId);expect(persisted.debrief.notes).toBe(text);expect(persisted.debrief.worked).toBe('Synthetic legacy brief update');expect(persisted.notes).toBe(plan.notes);expect(persisted.successMeasures).toEqual([]);
 // Existing saved business records are unchanged by the occurrence Notes save.
 expect(saved.calendarEvents).toEqual(seedStored.calendarEvents);expect(saved.standards).toEqual(seedStored.standards);expect(saved.scheduleAssignments).toEqual(seedStored.scheduleAssignments);expect(saved.eventPlans.filter(p=>p.id!==planId)).toEqual(seedStored.eventPlans.filter(p=>p.id!==planId));
 await page.reload();await expect(notes).toHaveValue(text);expect(writes).toBe(1);await lastQuestion.scrollIntoViewIfNeeded();await page.screenshot({path:testInfo.outputPath('notes-desktop.png')});
 const created=await page.request.post('/api/auth/users',{data:{displayName:'E2E Notes Readonly',pin:'7755',role:'Reception',permissions:['EVENTS_VIEW','HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']}});expect(created.ok(),await created.text()).toBe(true);const createdUser=(await created.json()).user;
 const readerContext=await browser.newContext({baseURL:origin});try{
  const reader=await readerContext.newPage(),signed=await reader.request.post('/api/auth/login',{data:{userCode:createdUser.userCode,pin:'7755'}});expect(signed.ok()).toBe(true);
  const readerToken=signed.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(readerToken).toBeTruthy();await readerContext.addCookies([{name:'houseos_session',value:readerToken,url:origin,httpOnly:true,sameSite:'Lax'}]);
  await reader.goto(`/operations/events/${id}`);await expect(reader.getByRole('region',{name:'Event results'})).toContainText('Synthetic Notes — additional details');await expect(reader.getByLabel('Notes',{exact:true})).toHaveCount(0);await expect(reader.getByRole('button',{name:'Save event results',exact:true})).toHaveCount(0);
  await reader.reload();await expect(reader.getByRole('region',{name:'Event results'})).toContainText('Second line & <plain text>.');
  const denied=await reader.request.patch(`/api/events/${id}/command`,{data:{debrief:{...persisted.debrief,notes:'Denied replacement'},expectedPlan:persisted}});expect(denied.status()).toBe(403);expect((await read()).state.eventPlans.find(p=>p.id===planId).debrief.notes).toBe(text);
 }finally{await readerContext.close()}
 await notes.fill('');await page.getByRole('button',{name:'Save debrief only',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Debrief saved.'})).toBeVisible();
 await page.reload();await expect(notes).toHaveValue('');expect((await read()).state.eventPlans.find(p=>p.id===planId).debrief.notes).toBe('');
 await page.setViewportSize({width:390,height:844});await notes.scrollIntoViewIfNeeded();await expect(notes).toBeVisible();await page.screenshot({path:testInfo.outputPath('notes-390.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
