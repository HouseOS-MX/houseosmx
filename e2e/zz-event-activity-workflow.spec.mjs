import {test,expect} from '@playwright/test';

const cookie=response=>response.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];

test('Activity Standard publication is durable and Event Command exposes its pinned execution brief',async({page,browser})=>{
 const baseURL=test.info().project.use.baseURL;
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);const ownerToken=cookie(login);expect(ownerToken).toBeTruthy();
 await page.context().addCookies([{name:'houseos_session',value:ownerToken,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 const read=async(request=page.request)=>{const response=await request.get('/api/shared/tools');expect(response.ok()).toBe(true);return response.json()};
 await page.goto('/tools/events');await expect.poll(async()=>Boolean((await read()).state)).toBe(true);
 const before=await read(),eventId='ACTIVITY-E2E-PUBLISH';
 const activity={id:eventId,title:'Synthetic weekly welcome',type:'ACTIVITY',date:'2026-09-25',start:'20:00',end:'22:00',location:'Rooftop',owner:'Activities',status:'DRAFT',guestFacing:true};
 const seeded=await page.request.put('/api/shared/tools',{data:{expectedRevision:before.revision,state:{...before.state,calendarEvents:[...before.state.calendarEvents.filter(row=>row.id!==eventId),activity]}}});expect(seeded.ok(),await seeded.text()).toBe(true);
 await page.reload();await page.locator('.tool-toolbar-left select').selectOption(eventId);
 await page.getByLabel('Activity title').fill('Synthetic hosted welcome');
 await page.getByLabel('Intention',{exact:true}).fill('Create a hosted weekly welcome');
 await page.getByLabel('Guest promise',{exact:true}).fill('Every guest is personally welcomed');
 await page.getByLabel('What this event must not become').fill('An anonymous party');
 await page.getByLabel('Apapacho expression').fill('Names, introductions and visible hosts');
 await page.getByLabel('Decision rules').fill('Pause entry when hosting capacity is reached');
 const plan=page.getByRole('region',{name:'Master execution plan'});await plan.getByRole('button',{name:'Add departmental action'}).click();
 const action=plan.getByRole('article').first();await action.getByLabel('Required outcome').fill('Prepare and host the welcome circle');await action.getByLabel('Named action owner').fill('Activities lead');await action.getByLabel('Workstream',{exact:true}).fill('Guest welcome');
 await page.locator('[data-brief-section="6"] textarea').nth(0).fill('Sound check complete');
 await page.locator('[data-brief-section="6"] textarea').nth(1).fill('Move inside if rain starts');
 await page.locator('[data-brief-section="6"] textarea').nth(4).fill('Protect quiet-hours handover');
 const targets=page.getByRole('region',{name:'Event success targets'});await targets.getByRole('button',{name:'Add success target'}).click();await targets.getByLabel('Target name').fill('Participation');await targets.getByLabel('Target value').fill('40');await targets.getByLabel('Unit').fill('guests');
 let writes=0;page.on('request',request=>{if(request.method()==='PUT'&&request.url().includes('/api/shared/tools'))writes++});
 await page.getByRole('button',{name:'Create activity standard'}).click();await expect(page.getByRole('status').filter({hasText:'Activity Standard'})).toContainText('saved as a draft');
 let state=await read();let standard=state.state.standards.find(row=>row.activityDefinition?.activityKey==='synthetic-weekly-welcome');expect(standard).toMatchObject({status:'DRAFT',version:1,activityDefinition:{title:'Synthetic hosted welcome',intention:'Create a hosted weekly welcome'}});
 const beforePublishWrites=writes;await page.getByRole('button',{name:'Publish standard v1'}).click();await expect(page.getByRole('status').filter({hasText:'Activity Standard'})).toContainText('published');await expect.poll(async()=>((await read()).state.standards.find(row=>row.id===standard.id)?.status)).toBe('PUBLISHED');expect(writes-beforePublishWrites).toBe(1);
 await page.reload();await page.locator('.tool-toolbar-left select').selectOption(eventId);await expect(page.getByRole('button',{name:'Apply standard v1'})).toBeVisible();
 const beforeApplyWrites=writes;await page.getByRole('button',{name:'Apply standard v1'}).click();await expect(page.getByRole('status').filter({hasText:'available in Event Command'})).toContainText('available in Event Command');await expect.poll(async()=>((await read()).state.eventPlans.find(row=>row.eventId===eventId)?.activityStandardVersion)).toBe(1);expect(writes-beforeApplyWrites).toBe(1);
 state=await read();expect(state.state.calendarEvents.find(row=>row.id===eventId)).toMatchObject({activityStandardId:standard.id,activityStandardVersion:1,status:'PUBLISHED'});
 await page.goto(`/operations/events/${eventId}`);await page.locator('#event-brief > summary').click();
 await expect(page.getByRole('region',{name:'Event overview'})).toContainText('Create a hosted weekly welcome');
 const brief=page.getByRole('region',{name:'Approved execution brief'});for(const text of ['Prepare and host the welcome circle','Activities lead','Guest welcome'])await expect(page.getByRole('region',{name:'Event Day Sheet'})).toContainText(text);for(const text of ['Sound check complete','Move inside if rain starts','Protect quiet-hours handover'])await expect(brief).toContainText(text);await expect(brief.locator('textarea,button,input:not([type=checkbox])')).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Event Day Sheet'})).toBeVisible();await expect(page.getByRole('region',{name:'Event results'})).toBeVisible();
 await page.goto('/tools/events');await page.locator('.tool-toolbar-left select').selectOption(eventId);await page.getByRole('button',{name:'Create v2 revision'}).click();await expect(page.getByRole('button',{name:'Publish standard v2'})).toBeVisible();await page.getByLabel('Intention',{exact:true}).fill('Revised v2 intention');await page.getByRole('button',{name:'Publish standard v2'}).click();await expect.poll(async()=>((await read()).state.standards.some(row=>row.version===2&&row.status==='PUBLISHED'))).toBe(true);
 await page.goto(`/operations/events/${eventId}`);await page.locator('#event-brief > summary').click();await expect(page.getByRole('region',{name:'Event overview'})).toContainText('Create a hosted weekly welcome');await expect(page.getByRole('region',{name:'Event overview'})).not.toContainText('Revised v2 intention');
 // The replacement date must use v1 even though v2 has since been published.
 const latest=await read(),pinned=latest.state.calendarEvents.find(row=>row.id===eventId);
 const oldPlan=latest.state.eventPlans.find(row=>row.eventId===eventId);
 const moved={...pinned,id:eventId+'-MOVED',title:'Rescheduled welcome',date:'2026-10-01',status:'DRAFT'};
 const create=await page.request.put('/api/shared/tools',{data:{expectedRevision:latest.revision,state:{...latest.state,calendarEvents:[...latest.state.calendarEvents,moved]}}});
 expect(create.ok(),await create.text()).toBe(true);
 await page.goto('/tools/calendar?date='+moved.date);
 await page.locator('.calendar-week-card').filter({hasText:moved.title}).click();
 await page.locator('#calendar-selected').getByRole('button',{name:'Publish',exact:true}).click();
 await page.getByRole('link',{name:'Open checklist in Event Command'}).click();
 await expect(page).toHaveURL(new RegExp('/operations/events/'+moved.id));
 await expect(page.getByRole('region',{name:'Event Day Sheet'})).toContainText('Prepare and host the welcome circle');
 await page.reload();
 await expect(page.getByRole('region',{name:'Event Day Sheet'})).toContainText('Prepare and host the welcome circle');
 const final=(await read()).state;
 expect(final.eventPlans.filter(row=>row.eventId===moved.id)).toMatchObject([{activityStandardVersion:1,status:'PUBLISHED'}]);
 expect(final.eventPlans.find(row=>row.eventId===eventId)).toEqual(oldPlan);
 const user=await page.request.post('/api/auth/users',{data:{displayName:'Synthetic Activity Reader',userCode:'84',pin:'7755',role:'Reception',permissions:['EVENTS_VIEW','HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']}});expect(user.ok(),await user.text()).toBe(true);
 const readerContext=await browser.newContext({baseURL});try{const reader=await readerContext.newPage(),signed=await reader.request.post('/api/auth/login',{data:{userCode:'84',pin:'7755'}});expect(signed.ok()).toBe(true);await readerContext.addCookies([{name:'houseos_session',value:cookie(signed),url:baseURL,httpOnly:true,sameSite:'Lax'}]);await reader.goto(`/operations/events/${eventId}`);await reader.locator('#event-brief > summary').click();await expect(reader.getByRole('region',{name:'Event Day Sheet'})).toContainText('Prepare and host the welcome circle');await expect(reader.getByRole('region',{name:'Approved execution brief'}).locator('textarea,button,input:not([type=checkbox])')).toHaveCount(0);const current=await read(),denied=await reader.request.put('/api/shared/tools',{data:{expectedRevision:current.revision,state:current.state}});expect(denied.status()).toBe(403);}finally{await readerContext.close()}
 const anonymous=await browser.newContext({baseURL});try{expect((await anonymous.request.get(`/api/events/${eventId}/command`)).status()).toBe(401);expect((await anonymous.request.put('/api/shared/tools',{data:{expectedRevision:0,state:{}}})).status()).toBe(401);}finally{await anonymous.close()}
});
