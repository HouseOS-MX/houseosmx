import {test,expect} from '@playwright/test';

test('access role, work function and staff type remain independent through save, failure and refresh',async({page,browser})=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const cookie=r=>r.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
 await page.context().addCookies([{name:'houseos_session',value:cookie(login),url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
 await page.goto('/tools/people');
 const read=async()=>{const r=await page.request.get('/api/shared/tools');expect(r.ok()).toBe(true);return r.json()};
 await expect.poll(async()=>Boolean((await read()).state)).toBe(true);
 const created=await page.request.post('/api/people',{data:{action:'CREATE',person:{name:'E2E role separation',primaryFunction:'Front Desk',functions:['Front Desk'],active:true,capabilities:[]}}});
 expect(created.ok(),await created.text()).toBe(true);const person=(await created.json()).person;
 const account=await page.request.post('/api/auth/users',{data:{personId:person.id,displayName:person.name,userCode:person.userCode,pin:'7755',role:'Front Desk Lead',permissions:['MAINTENANCE_ASSIGN','MAINTENANCE_VIEW','TOOLS_SCHEDULE','HOUSE_OVERVIEW_VIEW'],properties:['8335835769864192']}});
 expect(account.ok(),await account.text()).toBe(true);const user=(await account.json()).user;
 const bound=await page.request.post('/api/people',{data:{userId:user.id,personId:person.id}});expect(bound.ok(),await bound.text()).toBe(true);
 await page.reload();
 const card=page.locator('details.criteria-item').filter({has:page.locator('summary b',{hasText:person.name})});
 await expect(card.locator(':scope > summary')).toContainText('Front Desk Lead');
 await expect(card.locator(':scope > summary')).toContainText('Function: Front Desk');
 await expect(card.locator(':scope > summary')).toContainText('Staff type not recorded');
 await card.locator(':scope > summary').click();await card.getByRole('combobox',{name:'Staff type',exact:true}).selectOption('VOLUNTEER');
 await card.getByRole('button',{name:'Save profile',exact:true}).click();
 await expect.poll(async()=>(await read()).state.people.find(p=>p.id===person.id)?.staffType).toBe('VOLUNTEER');
 await page.reload();await expect(card.locator(':scope > summary')).toContainText('Volunteer');await expect(card.locator(':scope > summary')).toContainText('Front Desk Lead');
 const roles=await page.request.get('/api/people/role-labels');expect(roles.ok()).toBe(true);expect((await roles.json()).roles.find(p=>p.personId===person.id).role).toBe('Front Desk Lead');
 await card.locator(':scope > summary').click();await card.getByRole('combobox',{name:'Staff type',exact:true}).selectOption('STAFF');
 let writes=0;await page.route('**/api/shared/tools',async route=>{if(route.request().method()==='PUT'){writes++;return route.fulfill({status:503,json:{error:'Synthetic save unavailable'}})}return route.continue()});
 await card.getByRole('button',{name:'Save profile',exact:true}).click();
 await expect(page.getByText('PEOPLE:',{exact:true}).locator('..')).toContainText('Tools save is unconfirmed. Refresh saved shared state before retrying.');expect(writes).toBe(1);
 expect((await read()).state.people.find(p=>p.id===person.id).staffType).toBe('VOLUNTEER');
 await page.unroute('**/api/shared/tools');await page.reload();await expect(card.locator(':scope > summary')).toContainText('Volunteer');expect(writes).toBe(1);
 const current=await read(),ticketId='MT-E2E-ROLE-DISPLAY';
 const seeded=await page.request.put('/api/shared/tools',{data:{expectedRevision:current.revision,state:{...current.state,maintenanceTickets:[...current.state.maintenanceTickets,{id:ticketId,title:'Synthetic role display',area:'Synthetic',owner:'Maintenance',detail:'Local fixture',severity:'NORMAL',status:'OPEN',reportedAt:'Now',due:'Today',evidence:[]}]}}});expect(seeded.ok(),await seeded.text()).toBe(true);
 await page.goto('/tools/maintenance');await page.locator('.maintenance-row').filter({hasText:ticketId}).getByRole('button',{name:'→ DIAGNOSING'}).click();await expect.poll(async()=>(await read()).state.maintenanceTickets.find(t=>t.id===ticketId).status).toBe('DIAGNOSING');
 const second=await browser.newContext();const manager=await second.newPage();
 try{
  const signed=await manager.request.post('/api/auth/login',{data:{userCode:user.userCode,pin:'7755'}});expect(signed.ok()).toBe(true);
  await second.addCookies([{name:'houseos_session',value:cookie(signed),url:'http://127.0.0.1:3000',httpOnly:true,sameSite:'Lax'}]);
  const visible=await manager.request.get('/api/people/role-labels');expect(visible.ok()).toBe(true);expect((await visible.json()).roles.find(p=>p.personId===person.id).role).toBe('Front Desk Lead');
  await manager.goto('/tools/maintenance');const row=manager.locator('.maintenance-row').filter({hasText:ticketId});
  const option=row.locator('select option').filter({hasText:person.name});
  await expect(option).toHaveText(`${person.name} · Front Desk Lead (custom permissions) · Function: Front Desk · Volunteer`);
  const latest=await read();const denied=await manager.request.put('/api/shared/tools',{data:{expectedRevision:latest.revision,state:{...latest.state,people:latest.state.people.map(p=>p.id===person.id?{...p,staffType:'STAFF'}:p)}}});expect(denied.status()).toBe(403);
  await manager.route('**/api/people/role-labels',route=>route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable'}}));
  await manager.reload();await expect(option).toHaveText(`${person.name} · Access role unavailable · Function: Front Desk · Volunteer`);
 }finally{await second.close()}
 // All identities/state are synthetic and confined to the runner's disposable SQLite database.
});






