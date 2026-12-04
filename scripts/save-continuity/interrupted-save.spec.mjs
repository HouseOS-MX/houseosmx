import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {checkDepartureRetries} from './departure-retries.mjs';

test.beforeEach(async({page,baseURL})=>{
  expect(new URL(baseURL).origin).toBe('http://127.0.0.1:' + (process.env.HOUSEOS_REHEARSAL_PORT || '3000'));
  let r=await page.request.post('/api/auth/bootstrap',{data:{displayName:'Synthetic Owner',pin:'2468'}});
  if(r.status()===409)r=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(r.ok()).toBe(true);
  const token=r.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token).toBeTruthy();
  await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
});

async function loseFirstConfirmation(page, method, path, click) {
  const cutover=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
  expect(cutover.status()).toBe(204);
  let sent=0, reply;
  await page.route('**'+path,async route=>{
    if(route.request().method()!==method)return route.continue();
    sent++;
    // Let the real server persist first. Only the return trip is interrupted.
    const r=await route.fetch({headers:await route.request().allHeaders()});
    reply={status:r.status(),server:r.headers()['x-local-rehearsal-version']};
    await route.abort('connectionreset');
  });
  await click();
  await expect.poll(()=>reply).toEqual({status:200,server:'candidate'});
  await page.unroute('**'+path);
  expect(sent).toBe(1);
}
for (const phase of ['opening', 'closing']) {
  test('Bar '+phase+' checklist survives a lost save confirmation and retry', async ({page}) => {
    const first = await page.goto('/operations/bar');
    expect(await first.headerValue('x-local-rehearsal-version')).toBe('old');
    const list = page.locator('details[aria-label="'+phase+' checklist"]');
    await list.locator('summary').click();
    const item = list.getByRole('button', {name: /^Mark done:/}).first();
    await expect(item).toBeEnabled();
    const label = await item.getAttribute('aria-label');
    const request = page.waitForRequest(r => r.method()==='POST' && new URL(r.url()).pathname==='/api/bar/checklists');
    await loseFirstConfirmation(page, 'POST', '/api/bar/checklists', () => item.click());
    const command = (await request).postDataJSON();
    const read = async () => {
      const response = await page.request.get('/api/bar/checklists?date='+command.date);
      expect(response.status()).toBe(200);
      return (await response.json()).data;
    };
    const saved = await read();
    expect(saved.completions.filter(row => row.operationId === command.operationId)).toHaveLength(1);
    await expect(page.getByRole('button',{name:'Retry same save'})).toBeEnabled();
    await page.getByRole('button',{name:'Retry same save'}).click();
    const done = list.getByRole('button',{name:label.replace('Mark done:', 'Done:'),exact:true});
    await expect(done).toBeDisabled();
    await page.reload();
    await list.locator('summary').click();
    await expect(done).toBeDisabled();
    expect(await read()).toMatchObject({revision:saved.revision,completions:saved.completions});
  });
}
for (const [decision, status] of [['Approve','APPROVED'], ['Decline','DECLINED']]) {
  test('Late-checkout approval queue retains one '+decision+' decision after a lost reply', async ({page,playwright,baseURL}) => {
    const key = randomUUID();
    const name = 'Synthetic late checkout '+key;
    const note = ('Decision note '+key+'\n').repeat(6).trim();
    const data = {policyKey:'LATE_CHECKOUT',subjectType:'LATE_CHECKOUT',subjectId:key,dedupeKey:key,
      requiredDecision:name,impact:'Synthetic departure',recommendedAction:decision,noDecisionConsequence:'Remain pending'};
    const {nextUserCode:userCode} = await (await page.request.get('/api/auth/users')).json();
    const created = await page.request.post('/api/auth/users',{data:{displayName:'Synthetic requester '+userCode,
      userCode,pin:'7755',role:'Reception',permissions:['DEPARTURES_VIEW'],properties:['8335835769864192']}});
    expect(created.ok()).toBe(true);
    const requester = await playwright.request.newContext({baseURL});
    let approval;
    try {
      const login = await requester.post('/api/auth/login',{data:{userCode,pin:'7755'}});
      expect(login.ok()).toBe(true);
      const session = login.headers()['set-cookie']?.match(/(?:^|,\s*)(houseos_session=[^;]+)/)?.[1];
      expect(session).toBeTruthy();
      const seed = await requester.post('/api/approvals',{data,headers:{cookie:session}});
      expect(seed.status()).toBe(200);
      approval = (await seed.json()).approval;
      expect(approval.status).toBe('PENDING');
    } finally { await requester.dispose(); }
    const initial = await page.goto('/operations');
    expect(await initial.headerValue('x-local-rehearsal-version')).toBe('old');
    const row = page.locator('.row').filter({has:page.getByText(name,{exact:true})});
    const button = row.getByRole('button',{name:decision,exact:true});
    await expect(button).toBeEnabled();
    let legacy = false;
    const answerLegacy = async dialog => {
      expect(dialog.type()).toBe('prompt');
      legacy = true;
      await dialog.accept(note);
    };
    page.once('dialog',answerLegacy);
    try {
      await loseFirstConfirmation(page,'PATCH','/api/approvals',async () => {
        await button.click();
        if (legacy) return;
        const prompt = page.getByRole('dialog');
        await prompt.getByRole('textbox').fill(note);
        await prompt.getByRole('button',{name:'Continue'}).click();
      });
    } finally { page.off('dialog',answerLegacy); }
    const repeated = await page.request.patch('/api/approvals',{data:{id:approval.id,action:decision.toUpperCase(),note}});
    expect(repeated.status()).toBe(200);
    await page.reload();
    await expect(row.getByText(status,{exact:true})).toBeVisible();
    const saved = (await (await page.request.get('/api/approvals')).json()).approvals.find(record=>record.id===approval.id);
    expect(saved.decisionNote).toBe(note);
    expect(saved.events.filter(event=>event.type===status)).toHaveLength(1);
  });
}
test('Departure contact receipts distinguish a retry from a new staff contact',async({page})=>{
  const loaded=await page.goto('/app');
  expect(await loaded.headerValue('x-local-rehearsal-version')).toBe('old');
  const cutover=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
  expect(cutover.status()).toBe(204);
  await checkDepartureRetries(page.request,'E2E-CONDUCT-R1','x-local-rehearsal-version','candidate');
});
async function toolsState(page) {
  const r=await page.request.get('/api/shared/tools');
  expect(r.status(),'read saved synthetic event').toBe(200);
  return r.json();
}

test('calendar creation recovers an already committed save once when the old tab misses the response',async({page})=>{
  const title='Synthetic calendar '+randomUUID();
  const promise='Synthetic long handover detail. '.repeat(24).trim();
  const r=await page.goto('/tools/calendar');
  expect(await r.headerValue('x-local-rehearsal-version')).toBe('old');
  const form=page.getByRole('form',{name:'Create calendar object'});
  await form.getByRole('combobox').first().selectOption('EVENT');
  for(const [name,value] of Object.entries({title,promise,location:'Synthetic floor',owner:'Synthetic host',start:'17:00',end:'19:00'})){
    await form.locator('[name="'+name+'"]').fill(value);
  }
  const button=form.getByRole('button',{name:/Create draft for/});
  await loseFirstConfirmation(page,'PUT','/api/shared/tools',()=>button.click());
  const matches=async()=>(await toolsState(page)).state.calendarEvents.filter(row=>row.title===title);
  await expect.poll(async()=>(await matches()).length).toBe(1);
  expect((await matches())[0].promise).toBe(promise);
  await expect(button).toBeEnabled();
  if(await form.locator('[name=title]').inputValue()===title) await button.click();
  await expect(button).toBeEnabled();
  await page.reload();
  expect((await matches()).length,'one calendar object after retry and reload').toBe(1);
});

test('Event Brief recovers its long draft and the original saved text after a lost reply',async({page})=>{
  const eventId=randomUUID(), title='Event '+eventId, text=('Line for staff '+eventId+'\n').repeat(24).trim();
  const before=await toolsState(page);
  const entry={id:eventId,title,type:'EVENT',date:'2099-12-01',start:'17:00',end:'19:00',location:'Synthetic',owner:'Synthetic lead',status:'DRAFT'};
  const seed=await page.request.put('/api/shared/tools',{data:{expectedRevision:before.revision,state:{...before.state,calendarEvents:[...before.state.calendarEvents,entry]}}});
  expect(seed.ok()).toBe(true);
  const url='/tools/events?event='+eventId;
  const first=await page.goto(url);
  expect(await first.headerValue('x-local-rehearsal-version')).toBe('old');
  const field=page.getByLabel('Intention',{exact:true});
  await field.fill(text);
  await loseFirstConfirmation(page,'PUT','/api/shared/tools',()=>page.getByRole('button',{name:'Save draft',exact:true}).click());
  await page.reload();
  await expect(field).toHaveValue(text);
  const check=page.getByRole('button',{name:'Check saved brief',exact:true});
  if(await check.isVisible())await check.click();
  const records=(await toolsState(page)).state.eventPlans.filter(row=>row.eventId===eventId);
  expect(records).toHaveLength(1);
  expect(records[0].intention).toBe(text);
});

for (const status of [409,503]) {
  test('Calendar keeps the full draft after an explicit '+status+' rejection and a reload', async({page})=>{
    const title='Rejected calendar '+randomUUID();
    const promise='Synthetic unrepeated instructions for staff. '.repeat(24).trim();
    const r=await page.goto('/tools/calendar');
    expect(await r.headerValue('x-local-rehearsal-version')).toBe('old');
    const form=page.getByRole('form',{name:'Create calendar object'});
    await form.getByRole('combobox').first().selectOption('SPECIAL_DATE');
    const values={title,location:'Synthetic floor',owner:'Synthetic host',promise};
    for (const [name,value] of Object.entries(values))await form.locator('[name="'+name+'"]').fill(value);
    const switched=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
    expect(switched.status()).toBe(204);
    let refusals=0;
    await page.route('**/api/shared/tools',route=>{
      if(route.request().method()!=='PUT')return route.continue();
      refusals++;
      return route.fulfill({status,json:{ok:false,error:'Synthetic pre-commit rejection'}});
    });
    await form.getByRole('button',{name:/Create draft for/}).click();
    await expect.poll(()=>refusals).toBeGreaterThan(0);
    await expect(page.locator('#calendar-create [role=alert]')).toBeVisible();
    for(const [name,value] of Object.entries(values))await expect(form.locator('[name="'+name+'"]')).toHaveValue(value);
    expect((await toolsState(page)).state.calendarEvents.filter(row=>row.title===title)).toHaveLength(0);
    const next=await page.reload();
    expect(await next.headerValue('x-local-rehearsal-version')).toBe('candidate');
    await form.getByRole('combobox').first().selectOption('SPECIAL_DATE');
    for(const [name,value] of Object.entries(values)){
      expect.soft(await form.locator('[name="'+name+'"]').inputValue(),'retained '+name).toBe(value);
    }
  });
}

test('simultaneous staff record, profile, cash and payment saves leave one copy after refresh',async({page})=>{
  const initial=await page.goto('/app');
  expect(await initial.headerValue('x-local-rehearsal-version')).toBe('old');
  const cutover=await page.request.post('/__local_rehearsal__/switch',{headers:{'x-synthetic-release-test':'draft-sweep'}});
  expect(cutover.status()).toBe(204);
  const api=page.request;
  async function canonical(scope){
    const read=await api.get('/api/shared/'+scope);expect(read.ok()).toBe(true);return read.json();
  }
  async function repeat(path,body){
    const send=()=>api.post(path,{data:body});
    const pair=await Promise.all([send(),send()]);
    expect(pair.every(r=>r.ok()||r.status()===409)).toBe(true);
    expect(pair.some(r=>r.ok())).toBe(true);
    const confirmation=await send();
    expect(confirmation.ok(),path+' confirms original save').toBe(true);
    return confirmation.json();
  }
  const op=randomUUID();
  const profile=await repeat('/api/people',{action:'CREATE',requestId:op,person:{name:'Synthetic '+op,primaryFunction:'Front Desk',notes:'Long profile note '.repeat(24)}});
  expect((await canonical('tools')).state.people.filter(row=>row.id===profile.person.id)).toHaveLength(1);
  const info={requestId:randomUUID(),personId:profile.person.id,type:'REVIEW',effectiveDate:'2099-12-01',title:'Synthetic '+op,detail:'Long staff file '.repeat(20).trim()};
  const file=await repeat('/api/staff-files',info);
  const changed=await api.post('/api/staff-files',{data:{...info,detail:'Different facts'}});
  expect(changed.status()).toBe(409);
  expect((await (await api.get('/api/staff-files?personId='+profile.person.id)).json()).records.filter(r=>r.id===file.record.id&&r.detail===info.detail)).toHaveLength(1);
  let house=await canonical('house');
  const category={level1:'Operations',level2:'Staff Costs',level3:'Meals'};
  const cash=await repeat('/api/money/cash',{requestId:randomUUID(),expectedRevision:house.revision,purpose:op,amount:12.34,due:'2099-12-01',source:'PETTY_CASH',category});
  house=await canonical('house');
  expect(house.state.cashRequests.filter(row=>row.purpose===op)).toHaveLength(1);
  expect(house.state.auditTrail.filter(row=>row.entityId===cash.cashRequest.id)).toHaveLength(1);
  await repeat('/api/money/payments',{action:'CREATE',requestId:randomUUID(),expectedRevision:house.revision,purpose:op,amount:12.34,due:'2099-12-01',vendor:'Synthetic'});
  await page.reload();
  const saved=await canonical('house');
  expect(saved.state.payments.filter(row=>row.purpose===op)).toHaveLength(1);
});
