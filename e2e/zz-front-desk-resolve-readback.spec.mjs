import {test, expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';

const property = '8335835769864192';
const label = 'E2E Conduct Guest · Guest Conduct & Safety';
const evidence = 'The required response is complete and there is no outstanding conduct action.';

async function useLoginCookie(page,baseURL,response) {
  const cookie = (response.headers()['set-cookie'] || '').match(/(?:^|,\s*)houseos_session=([^;]+)/);
  expect(cookie).toBeTruthy();
  await page.context().addCookies([{name:'houseos_session',value:cookie[1],url:baseURL,httpOnly:true,sameSite:'Lax'}]);
}

async function establishSession(page, baseURL, role) {
  let response = await page.request.post('/api/auth/bootstrap', {data:{displayName:'E2E Owner',pin:'2468'}});
  if (response.status() === 409) response = await page.request.post('/api/auth/login', {data:{userCode:'01',pin:'2468'}});
  expect(response.ok()).toBe(true);
  await useLoginCookie(page,baseURL,response);
  if (role === 'Reception') {
    const users = await page.request.get('/api/auth/users');
    expect(users.ok(), await users.text()).toBe(true);
    const {nextUserCode:userCode} = await users.json();
    const created = await page.request.post('/api/auth/users', {data:{displayName:'Synthetic case operator '+userCode,userCode,pin:'7755',role,permissions:'ROLE_DEFAULT',properties:[property]}});
    expect(created.ok(), await created.text()).toBe(true);
    response = await page.request.post('/api/auth/login', {data:{userCode,pin:'7755'}});
    expect(response.ok()).toBe(true);
    await useLoginCookie(page,baseURL,response);
  }
}

async function setupCase(request, detail) {
  const reported = await request.post('/api/guest-care', {data:{action:'CREATE_CONDUCT',reservationID:'E2E-CONDUCT-R1',offense:'NOISE_AFTER_QUIET_HOURS',occurredAt:new Date().toISOString(),roomId:'room-24',detail}});
  const body = await reported.json();
  expect(body.ok, body.error).toBe(true);
  expect(body.caseRecord.conduct.policyLevel).toBe(1);
  return body.caseRecord;
}

function seedDeskReminders(){
  const file=process.env.HOUSEOS_DB_PATH;
  expect(file&&basename(dirname(file)).startsWith('houseos-e2e-')).toBe(true);
  const db=new DatabaseSync(file);
  const change=edit=>{
    const saved=db.prepare("SELECT revision,state_json FROM shared_documents WHERE scope='house'").get();
    const house=JSON.parse(saved.state_json);
    house.guestCases=edit(house.guestCases);
    expect(db.prepare("UPDATE shared_documents SET revision=revision+1,state_json=? WHERE scope='house' AND revision=?").run(JSON.stringify(house),saved.revision).changes).toBe(1);
  };
  const at=new Date().toISOString();
  const base={time:at,guestOwner:'Reception',severity:'medium',followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',blockedUnitIds:[]};
  const moveId='FD-AUTO-MOVE-SYNOLD-333-56-2026-09-07',reservationID='SYN-DESK-OVERDUE',arrivalId='FD-AUTO-NOSHOW-'+reservationID;
  const today=new Date(at);const day=delta=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(today.getTime()+delta*86_400_000));
  const clearance={caseId:moveId,originalBlockedUnitIds:['333-56'],operationId:'OP',auditId:'AUDIT',requestFingerprint:'receipt',propertyId:property,unitId:'333-56',sourceDate:'2026-09-07',originalCaseFingerprint:'record',recordedAt:'2026-09-08T15:00:00Z',actorId:'staff',actorName:'Synthetic owner',note:'Checked bed',ownerPhysicallyConfirmed:true,sourceAt:'2026-09-07T10:00:00Z',sourceRevision:1,meaning:'HISTORICAL_PHYSICAL_HOLD_ONLY_NOT_READY_OR_GUEST_RECOVERY'};
  const rows=[
    {...base,id:moveId,reservationID:'SYNOLD',time:'2026-09-07T17:00:00Z',guest:'Synthetic September move',immediateAction:'AUTO_DETECTED · Room move turnover',category:'Room move turnover',status:'WAITING_OPS',opsOwner:'Cleaning',roomId:'room-21',roomMoveHoldClearances:[clearance],detail:'Cloudbeds assignment moved from 21 - bed 3 to 21 - bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.'},
    {...base,id:arrivalId,reservationID,guest:'Synthetic overdue arrival',immediateAction:'AUTO_DETECTED · No-show',category:'No-show',status:'OPEN',opsOwner:'Reception',detail:'The Cloudbeds check-in date has passed and the recorded reservation status is not checked in, checked out or cancelled · 5 nights. This is not proof of physical absence. Review arrival or extension history, then explicitly resolve guest contact, payment, inventory and reservation outcomes.',noShow:{reservationID,guestName:'Synthetic overdue arrival',detectionKind:'OVERDUE_NON_ARRIVAL',path:'MULTI_NIGHT',nights:5,checkIn:day(-1),checkOut:day(4),operatingDate:day(0),sourceStatus:'confirmed',observedAt:at,lastObservedAt:at,detectedAt:at,contactOutcome:'NOT_RECORDED',paymentOutcome:'NOT_RECORDED',inventoryOutcome:'NOT_RECORDED',reservationOutcome:'NOT_RECORDED'}}
  ];
  const ids=rows.map(row=>row.id);
  change(cases=>[...cases.filter(row=>!ids.includes(row.id)),...rows]);db.close();
  return ids;
}

test('Front Desk resolves only the selected case after a matching saved receipt', async ({page,browser,baseURL}) => {
  const management = await browser.newContext({baseURL});
  let releaseRead;
  try {
    const ownerPage = await management.newPage();
    await establishSession(ownerPage, baseURL, 'Owner');
    await ownerPage.goto('/operations/guest-care');
    await expect.poll(async () => (await (await ownerPage.request.get('/api/guest-care')).json()).ok).toBe(true);
    const open = await setupCase(ownerPage.request,'Music continued in the synthetic common room after quiet hours.');
    const eligible = await setupCase(ownerPage.request,'Music continued in the synthetic lounge after quiet hours.');
    const warning = await ownerPage.request.post('/api/guest-care', {data:{id:eligible.id,action:'RECORD_VERBAL_WARNING',operationId:randomUUID(),expectedVersion:eligible.lifecycleVersion??0,note:'Reception explained quiet hours and recorded the guest response.'}});
    const warned = await warning.json();
    expect(warned.ok, warned.error).toBe(true);
    expect(open.id).not.toBe(eligible.id);
    await ownerPage.close();

    await establishSession(page, baseURL, 'Reception');
    await page.goto('/app');
    const actions = page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});
    const row = id => actions.locator(`[data-guest-action-id="${id}"]`);
    const protectedRow = row(open.id), target = row(eligible.id);
    await expect(protectedRow.getByText(label,{exact:true})).toBeVisible();
    await expect(target.getByText(label,{exact:true})).toBeVisible();
    await expect(protectedRow).toContainText(open.id);
    await expect(target).toContainText(eligible.id);
    await expect(protectedRow).toContainText(/verbal warning/i);
    await expect(protectedRow.getByRole('button',{name:'Confirm resolved'})).toHaveCount(0);
    const manage = protectedRow.locator(`a[href="/operations/guest-care?case=${encodeURIComponent(open.id)}"]`);
    await manage.click();
    await expect(page).toHaveURL(url => url.searchParams.get('case') === open.id);
    const linkedCase = page.locator('[data-linked-case="true"]');
    await expect(linkedCase).toHaveAttribute('id','guest-case-'+open.id);
    await expect(linkedCase).toBeFocused();
    await expect(linkedCase.getByRole('button',{name:'Record verbal warning',exact:true})).toBeVisible();
    await page.goto('/app');

    let rejected = false;
    const pendingRead = new Promise(resolve => { releaseRead = resolve; });
    const mutationIds = [];
    let savedButReadHeld = false;
    await page.route('**/api/guest-care*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === 'POST' && request.postDataJSON().action === 'RESOLVE_CONDUCT') {
        mutationIds.push(request.postDataJSON().id);
        if (!rejected) {
          rejected = true;
          return route.fulfill({status:403,json:{ok:false,error:'Synthetic action denied by the server.'}});
        }
      }
      if (request.method() === 'GET' && url.searchParams.get('caseId') === eligible.id && !savedButReadHeld) {
        const response = await route.fetch();
        const body = await response.json();
        expect(response.ok()).toBe(true);
        expect(body.caseRecord.status).toBe('RESOLVED');
        savedButReadHeld = true;
        await pendingRead;
        return route.fulfill({response,json:{...body,caseRecord:warned.caseRecord}});
      }
      return route.continue();
    });


    const confirm = target.getByRole('button',{name:'Confirm resolved',exact:true});
    await confirm.click();
    await target.getByLabel('Closure note').fill(evidence);
    const save = target.getByRole('button',{name:'Save closure'});
    await save.click();
    await expect(actions).toContainText('Access to this case was denied.');
    await expect(target).toBeVisible();
    await expect(actions).not.toContainText(/Resolution confirmed/i);
    await save.click();
    await expect.poll(() => savedButReadHeld).toBe(true);
    await expect(actions).not.toContainText(/Resolution confirmed/i);
    await expect(target).toBeVisible();
    releaseRead();
    const check = actions.getByRole('button',{name:/check saved/i});
    await expect(check).toBeVisible();
    await expect(actions).not.toContainText(/Resolution confirmed/i);
    await check.click();
    await expect(actions).toContainText(/Resolution confirmed/i);
    await expect(target).toHaveCount(0);
    await expect(protectedRow).toBeVisible();
    await page.reload();
    await expect(protectedRow.getByText(label,{exact:true})).toBeVisible();
    await expect(target).toHaveCount(0);
    const summary = page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});
    await expect(summary.locator(`[data-guest-case="${open.id}"]`)).toBeVisible();
    await expect(summary.locator(`[data-guest-case="${eligible.id}"]`)).toHaveCount(0);
    await protectedRow.getByRole('button',{name:'Record verbal warning',exact:true}).click();
    const noteField=protectedRow.getByLabel('Warning given and guest response');
    const saveWarning=protectedRow.getByRole('button',{name:'Save action'});
    await expect(noteField).toHaveAccessibleDescription('Record what was said and the guest’s response.');
    const warningRequests=[];
    page.on('request',req=>{if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/guest-care'&&req.postDataJSON().action==='RECORD_VERBAL_WARNING')warningRequests.push(req.postDataJSON());});
    await noteField.fill('   ');
    await expect(saveWarning).toBeDisabled();
    expect(warningRequests).toHaveLength(0);
    const evidenceNote='test';
    await noteField.fill(evidenceNote);
    await expect(saveWarning).toBeEnabled();
    // Commit a competing edit after Reception dispatches, so the exact version submitted is stale.
    await page.route('**/api/guest-care',async route=>{
      const req=route.request();
      if(req.method()!=='POST'||req.postDataJSON().action!=='RECORD_VERBAL_WARNING')return route.fallback();
      const concurrent=await management.request.post('/api/guest-care',{data:{id:open.id,action:'ADD_EVIDENCE_REFERENCE',expectedVersion:open.lifecycleVersion??0,operationId:randomUUID(),note:'Independent synthetic manager added context.'}});
      expect((await concurrent.json()).ok).toBe(true);
      return route.continue();
    },{times:1});
    await saveWarning.click();
    await expect(protectedRow.getByText('This case changed. Cancel and review the current case before saving.')).toBeVisible();
    await expect(noteField).toHaveValue(evidenceNote);
    await expect(saveWarning).toBeDisabled();
    await protectedRow.getByRole('button',{name:'Cancel',exact:true}).click();
    await protectedRow.getByRole('button',{name:'Record verbal warning',exact:true}).click();
    await noteField.fill(evidenceNote);
    let responseWritten,releaseResponse,resumeRead,readStarted;
    const wrote=new Promise(resolve=>{responseWritten=resolve;}),holdResponse=new Promise(resolve=>{releaseResponse=resolve;});
    const read=new Promise(resolve=>{readStarted=resolve;}),holdRead=new Promise(resolve=>{resumeRead=resolve;});
    await page.route('**/api/guest-care*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(req.method()==='POST'&&req.postDataJSON().action==='RECORD_VERBAL_WARNING'){
        const response=await route.fetch();expect(response.ok()).toBe(true);
        responseWritten();await holdResponse;return route.fulfill({response});
      }
      if(req.method()==='GET'&&url.searchParams.get('caseId')===open.id){
        readStarted();await holdRead;return route.continue();
      }
      return route.fallback();
    });
    try{
      await saveWarning.click();await wrote;
      await expect(protectedRow.getByRole('button',{name:'Saving warning…'})).toBeDisabled();
      await expect(noteField).toHaveValue(evidenceNote);
      releaseResponse();await read;
      await expect(protectedRow.getByRole('button',{name:'Checking warning…'})).toBeDisabled();
      await expect(protectedRow).not.toContainText('Verbal warning recorded.');
      resumeRead();
      await expect(protectedRow).toContainText('Verbal warning recorded.');
    }finally{releaseResponse();resumeRead();}
    expect(warningRequests).toHaveLength(2); // One stale request, one confirmed request after review.
    expect(new Set(warningRequests.map(request=>request.operationId)).size).toBe(2);
    await expect(protectedRow.getByRole('button',{name:'Confirm resolved',exact:true})).toBeVisible();
    expect(mutationIds).toEqual([eligible.id,eligible.id]);

    const records = (await (await management.request.get('/api/guest-care')).json()).cases;
    const resolved = records.find(c => c.id === eligible.id);
    expect(resolved.status).toBe('RESOLVED');
    expect(resolved.lifecycleHistory.filter(h => h.action === 'RESOLVE_CONDUCT')).toHaveLength(1);
    const warnedSibling = records.find(c => c.id === open.id);
    expect(warnedSibling.status).toBe('OPEN');
    expect(warnedSibling.conduct.outcome).toBe('VERBAL_WARNING_RECORDED');
    expect(warnedSibling.lifecycleHistory.filter(e=>e.action==='RECORD_VERBAL_WARNING')).toHaveLength(1);
    expect(warnedSibling.conduct.actionsTaken.find(e=>e.type==='RECORD_VERBAL_WARNING').note).toBe(evidenceNote);
  } finally {
    releaseRead?.();
    await management.close();
  }
});

test('Reception closes a complaint at Front Desk with its actual operator and outcome',async({page,browser,baseURL})=>{
  const owner=await browser.newContext({baseURL});
  try {
    const ownerPage=await owner.newPage();
    await establishSession(ownerPage,baseURL,'Owner');
    await ownerPage.goto('/app');
    await expect.poll(async () => (await (await ownerPage.request.get('/api/shared/house?metadata=1')).json()).revision).toBeGreaterThan(0);
    const data={action:'CREATE',category:'Complaint',reservationID:'E2E-CONDUCT-R1',guest:'Synthetic complaint guest',detail:'The desk replaced the missing item.',severity:'medium'};
    const create=async()=>{const r=await owner.request.post('/api/guest-care',{data:{...data,requestId:randomUUID()}});const body=await r.json();expect(body.ok,body.error).toBe(true);return body.caseRecord;};
    const first=await create(),other=await create();
    const reminders=seedDeskReminders();
    await establishSession(page,baseURL,'Reception');
    const operator=(await(await page.request.get('/api/auth/status')).json()).user;
    await page.goto('/app');
    const summary=page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});
    const summaryRow=id=>summary.locator('[data-guest-case="'+id+'"]');
    const actions=summary;
    const work=id=>actions.locator('[data-guest-action-id="'+id+'"]');
    const checkReminders=async()=>{
      await expect(summaryRow(other.id)).toBeVisible();await expect(work(other.id)).toBeVisible();
      for(const id of reminders){await expect(summaryRow(id)).toHaveCount(0);await expect(work(id)).toHaveCount(0);}
    };
    await checkReminders();
    await expect(page.getByRole('heading',{name:'Open Guest Actions',exact:true})).toHaveCount(0);
    await expect(page.locator('[data-guest-action-id='+JSON.stringify(first.id)+']')).toHaveCount(1);
    await expect(actions.getByRole('button',{name:'+ Guest complaint / request',exact:true})).toBeVisible();
    await work(first.id).getByRole('button',{name:'Close case',exact:true}).click();
    await expect(work(first.id).getByRole('button',{name:'Save closure'})).toBeDisabled();
    await work(first.id).getByLabel('Actual outcome').selectOption('HANDLED_AT_DESK');
    const note='Receipt printed and replacement supplied at the front desk.';
    await work(first.id).getByLabel('Closure note').fill(note);
    await work(first.id).getByRole('button',{name:'Save closure'}).click();
    await expect(actions).toContainText('Resolution confirmed');
    await expect(summaryRow(first.id)).toHaveCount(0);await expect(work(first.id)).toHaveCount(0);
    await expect(work(other.id)).toBeVisible();
    await page.reload();await checkReminders();
    await expect(summaryRow(first.id)).toHaveCount(0);await expect(work(first.id)).toHaveCount(0);
    const get=async id=>(await(await owner.request.get('/api/guest-care?caseId='+id)).json()).caseRecord;
    for(const id of reminders)expect((await get(id)).id).toBe(id);
    const saved=await get(first.id);
    expect(saved).toMatchObject({status:'RESOLVED',guestOutcome:'UNKNOWN',caseClosure:{actorId:operator.id,actorName:operator.displayName,note,outcome:'HANDLED_AT_DESK'}});
    expect(saved.lifecycleHistory.filter(e=>e.action==='CLOSE_GUEST_CASE')).toHaveLength(1);
    expect(saved.lifecycleHistory.at(-1)).toMatchObject({actorId:operator.id,actorName:operator.displayName,reason:note});
    expect((await get(other.id)).status).toBe('OPEN');
    await ownerPage.goto('/operations/guest-care?case='+first.id);
    await expect(ownerPage.locator('[data-linked-case="true"]')).toHaveAttribute('id','guest-case-'+first.id);
    await expect(ownerPage.locator('[data-linked-case="true"]')).toContainText('RESOLVED');
    await ownerPage.goto('/tools/reports');
    await ownerPage.getByLabel('Report type').selectOption('GUEST_CARE');
    await ownerPage.getByLabel('Current status').selectOption('CLOSED');
    await ownerPage.getByRole('button',{name:'Generate report'}).click();
    const entry=ownerPage.getByRole('row').filter({has:ownerPage.getByRole('link',{name:first.id,exact:true})});
    await expect(entry.getByText(operator.displayName,{exact:true})).toBeVisible();
    await entry.getByText('Closure details',{exact:true}).click(); await expect(entry.getByText('handled at desk',{exact:true})).toBeVisible(); await expect(entry.getByText(note,{exact:true})).toBeVisible();
    await ownerPage.reload();
    await expect(entry.getByText(operator.displayName,{exact:true})).toBeVisible();
    expect(await ownerPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);

  } finally {await owner.close();}
});

async function openWaitingComplaint(page,baseURL){
  await establishSession(page,baseURL,'Reception');
  await page.goto('/app');
  const id='SYN-RESTORE-'+randomUUID();
  const file=process.env.HOUSEOS_DB_PATH;
  expect(basename(dirname(file)).startsWith('houseos-e2e-')).toBe(true);
  const db=new DatabaseSync(file);
  try {
    await expect.poll(()=>Boolean(db.prepare("SELECT revision FROM shared_documents WHERE scope='house'").get())).toBe(true);
    const before=db.prepare("SELECT revision,state_json FROM shared_documents WHERE scope='house'").get();
    const house=JSON.parse(before.state_json);
    house.guestCases??=[];
    house.guestCases.unshift({id,guest:'Synthetic refund guest',category:'Complaint',detail:'Synthetic refund complaint',
      status:'WAITING_OPS',guestOwner:'Reception',opsOwner:'Reception',severity:'medium',time:new Date().toISOString(),
      guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',followUpStatus:'NOT_REQUIRED'});
    expect(db.prepare("UPDATE shared_documents SET revision=revision+1,state_json=? WHERE scope='house' AND revision=?").run(JSON.stringify(house),before.revision).changes).toBe(1);
  } finally { db.close(); }
  await page.reload();
  const row=page.locator('[data-guest-action-id="'+id+'"]');
  return {id,row};
}

test('Front Desk guides a waiting complaint from refund note through confirmed closure', async ({page,baseURL}) => {
  const {id,row}=await openWaitingComplaint(page,baseURL);
  const writes=[];
  page.on('request',req=>{
    if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/guest-care'&&req.postDataJSON()?.id===id) writes.push(req.postDataJSON());
  });
  await row.getByRole('button',{name:'Record restoration'}).click();
  const note=row.getByLabel('What confirms the issue was fixed?');
  const deadline=row.getByLabel(/Next follow-up/);
  const save=row.getByRole('button',{name:'Save restoration'});
  await note.fill('Refund was given');
  await save.click();
  await expect(row.getByRole('alert')).toHaveText('Choose a follow-up date and time to save the restoration.');
  await expect(deadline).toBeFocused();
  await expect(note).toHaveValue('Refund was given');
  expect(writes).toHaveLength(0);
  await deadline.fill('2026-12-12T14:30');
  await save.click();
  await row.getByRole('button',{name:'Record guest outcome'}).click();
  const read=async()=> (await (await page.request.get('/api/guest-care?caseId='+id)).json()).caseRecord;
  expect(await read()).toMatchObject({status:'FOLLOW_UP_PENDING',followUpDue:'2026-12-12T20:30:00.000Z',operationalOutcomeNote:'Refund was given'});
  await row.getByLabel('Actual outcome').selectOption('RECOVERED');
  await row.getByLabel('Outcome note').fill('Synthetic guest confirmed the refund resolved the complaint.');
  await row.getByRole('button',{name:'Save action'}).click();
  await expect(row).toHaveCount(0);
  expect(await read()).toMatchObject({status:'RESOLVED',guestOutcome:'RECOVERED'});
  expect(writes.map(r=>r.action)).toEqual(['MARK_OPERATIONAL_RESTORED','COMPLETE_FOLLOW_UP']);
  await expect(page.getByText('Resolution confirmed',{exact:false}).first()).toBeVisible();
  const detail='/operations/guest-care?case='+id;
  const linked=page.locator('[data-linked-case="true"]');
  await page.goto(detail);
  await expect(linked).toContainText('RESOLVED');
  await page.reload();
  await expect(linked).toContainText('RESOLVED');
  await establishSession(page,baseURL,'Owner');
  await page.goto(detail);
  await expect(linked).toHaveAttribute('id','guest-case-'+id);
  await expect(linked).toContainText('RESOLVED');
});

test('Front Desk closes a handled waiting complaint without a follow-up date', async ({page,baseURL}) => {
  const {id,row}=await openWaitingComplaint(page,baseURL);
  await row.getByRole('button',{name:'Close without follow-up'}).click();
  await expect(row.getByLabel(/Next follow-up/)).toHaveCount(0);
  await row.getByLabel('Actual outcome').selectOption('HANDLED_AT_DESK');
  await row.getByLabel('Closure note').fill('Partial refund issued at Reception.');
  await row.getByRole('button',{name:'Save closure'}).click();
  await expect(page.getByText('Resolution confirmed',{exact:false}).first()).toBeVisible();
  await expect(row).toHaveCount(0);
  const detail='/operations/guest-care?case='+id;
  await page.goto(detail);
  const linked=page.locator('[data-linked-case="true"]');
  await expect(linked).toContainText('Handled at Front Desk');
  await page.reload();
  await expect(linked).toContainText('RESOLVED');
  await establishSession(page,baseURL,'Owner');
  await page.goto(detail);
  await expect(linked).toContainText('Partial refund issued at Reception.');
  const saved=(await (await page.request.get('/api/guest-care?caseId='+id)).json()).caseRecord;
  expect(saved).toMatchObject({status:'RESOLVED',guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED'});
  expect(saved.followUpDue).toBeUndefined();
});
