import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomInt} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {stage,origin} from './stage.mjs';
import {chromium,expect} from '@playwright/test';
import {prepareStaffSaves} from '../save-continuity/hosted-forms.mjs';
import {prepareDraftChecks} from '../save-continuity/hosted-drafts.mjs';

const [baseline,candidate]=process.argv.slice(2);
if(![baseline,candidate].every(s=>/^[0-9a-f]{40}$/.test(s)))throw Error('Two exact source commits are required');
const oldForm=!execFileSync('git',['ls-tree','--name-only',baseline,'--','src/domain/dorm-inspection.ts'],{encoding:'utf8'}).trim();
const share=process.env.INSPECTION_PREVIEW_SHARE;
if(!share)throw Error('Missing branch-only preview access');
const run=randomBytes(8).toString('hex');
const secrets={A:'Bearer '+randomBytes(32).toString('hex'),B:'Bearer '+randomBytes(32).toString('hex')};
const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()-7*3600e3));
const staffSaves=process.env.HOUSEOS_TEST_STAFF_SAVES==='1';
if(staffSaves)assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
const settings={run,date:localDate,expires:Date.now()+45*60000,staffSaves};
const label=(phase,source)=>[run,phase,source].join('-');
const rolePins=Object.fromEntries(['81','82','83'].map(code=>[code,String(randomInt(1000,10000))]));
const pins={...(staffSaves?{rolePins}:{}),deskPin:String(randomInt(1000,10000)),ownerPin:String(randomInt(1000,10000))};
const browser=await chromium.launch();
const context=()=>browser.newContext({baseURL:origin,serviceWorkers:'block'});
const desk=await context(),owner=await context();
async function authorize(ctx){
  // The share credential applies only to the Git preview alias. Never follow an external redirect with it.
  const response=await ctx.request.get(origin+'/?_vercel_share='+encodeURIComponent(share),{maxRedirects:0});
  assert([200,302,303,307,308].includes(response.status()),'Preview access failed');
}
async function onlyPreview(ctx){
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await authorize(ctx);
}
async function ready(phase,source) {
  const digest=createHash('sha256').update(secrets[phase]).digest('hex');
  const sha=stage({...settings,phase,source,digest});
  console.log('Waiting for preview '+phase+' '+sha+' (source '+source+')');
  const end=Date.now()+12*60000;
  do {
    const r=await desk.request.get('/api/health',{maxRedirects:0,timeout:15000});
    if(r.ok()&&r.headers()['x-inspection-preview']===label(phase,source)){
      const health=await r.json();assert(health.ok&&health.deployment==='preview'&&health.storage?.managed);
      return;
    }
    await delay(5000);
  } while(Date.now()<end);
  throw Error('Timed out waiting for the exact isolated preview '+phase);
}
async function control(action,phase,source){
  const expected=label(phase,source);
  const deadline=Date.now()+60000;
  for (;;) {
    const r=await desk.request.post('/api/inspection-rehearsal',{maxRedirects:0,headers:{authorization:secrets[phase]},data:{action,...(action==='prepare'?pins:{})}});
    const marker=r.headers()['x-inspection-preview'];
    // Both earlier runs and the previous version reject this secret before doing any work.
    if(marker!==expected && r.status()===403 && Date.now()<deadline) {
      await delay(1500);
      continue;
    }
    assert.equal(marker,expected,'The exact preview must serve the fixture request');
    assert.equal(r.status(),200,'Preview fixture '+action+' failed');
    return r.json();
  }
}
async function login(ctx,code,pin){
  const page=await ctx.newPage();await page.goto('/app');
  // The earlier keypad was named by its placeholder. The new one has a label.
  await page.getByRole('textbox',{name:/^(?:User code|00)$/}).fill(code);
  for(const digit of pin)await page.getByRole('button',{name:digit,exact:true}).click();
  await page.getByRole('button',{name:'ENTER',exact:true}).click();
  await page.getByRole('button',{name:'Logout',exact:true}).waitFor({timeout:45000});
  return page;
}
const summaryText=/\b(\d+) inspections? completed today\b/i;
async function reloadVersion(page, expected) {
  const until=Date.now()+45000;
  for (;;) {
    const response=await page.reload();
    if(response?.ok() && (await response.headerValue('x-inspection-preview'))===expected) return;
    if(Date.now()>=until) throw Error('The requested preview version did not serve the page');
    await delay(1500);
  }
}
async function count(panel){
  let value;
  await expect.poll(async()=>{
    const match=(await panel.innerText()).match(summaryText);
    value=match ? Number(match[1]) : undefined;
    return value;
  },{timeout:45000}).toBeDefined();
  return value;
}
let current,prepared=false;
try{
  await onlyPreview(desk);await onlyPreview(owner);
  await ready('A',baseline);current=['A',baseline];prepared=true;
  const target=await control('prepare',...current);
  const page=await login(desk,'02',pins.deskPin),summary=page.getByTestId('inspection-day-summary').locator('strong');
  await reloadVersion(page,label('A',baseline));
  const before=await count(summary),boxes=page.getByTestId('inspection-summary-'+target.id).locator('..').getByRole('checkbox');
  assert.equal(before,target.completed);
  const targetSummary=page.getByTestId('inspection-summary-'+target.id);
  try {
    await expect(targetSummary).toBeVisible({timeout:45000});
    if(!await targetSummary.evaluate(element=>element.parentElement.open))await targetSummary.click();
    await expect(boxes).toHaveCount(oldForm?12:40,{timeout:15000});
  }catch(error){
    const queue=page.getByRole('region',{name:'Beds awaiting physical inspection'});
    const queueText=(await queue.textContent({timeout:2000}).catch(()=>''))||'';
    console.log('PREVIEW INSPECTION QUEUE',JSON.stringify({targetPresent:await targetSummary.count(),listed:await queue.locator('summary').count(),unavailable:/unavailable|unconfirmed/i.test(queueText),completed:before}));
    throw error;
  }
  for(const box of await boxes.all())await box.check();
  const submit=page.getByTestId('turnover-verify-'+target.id);
  await expect(submit).toBeEnabled();
  if(staffSaves)await (await login(owner,'01',pins.ownerPin)).close();
  const roles={};
  if(staffSaves){
    for(const [code,role] of [['81','bar'],['82','cleaning'],['83','maintenance']]){
      const ctx=await context();await onlyPreview(ctx);await (await login(ctx,code,rolePins[code])).close();roles[role]=ctx;
    }
  }
  const finishStaff=staffSaves?await prepareStaffSaves({owner,desk,roles,run,baseline:label('A',baseline)}):null;
  const finishDrafts=staffSaves?await prepareDraftChecks(owner,run,label('A',baseline)):null;
  await ready('B',candidate);current=['B',candidate];
  const candidateLedger=await control('refresh',...current);
  assert.equal(candidateLedger.revision,target.revision);
  assert.equal(candidateLedger.id,target.id);
  if(oldForm)assert.ok(candidateLedger.completed>=before);
  else assert.equal(candidateLedger.completed,before);
  let inspectionFailure;
  try {
  let draftFailure;
  if(finishDrafts){try{await finishDrafts(label('B',candidate));}catch(error){draftFailure=error;}}
  inspectionFailure=draftFailure;
  // The alias can reach a new deployment for health while the open browser still reaches
  // the earlier deployment for this route. Probe with reads only, then send exactly one save.
  await expect.poll(async()=>page.evaluate(async date=>{
    const params=new URLSearchParams({date,probe:String(Date.now())});
    const response=await fetch('/api/housekeeping/work?'+params,{cache:'no-store'});
    return response.headers.get('x-inspection-preview');
  },target.date),{timeout:60000,intervals:[500,1000,2000]}).toBe(label('B',candidate));
  // Probe the identical POST route from this still-open document with no command or bed.
  // Both deployed versions must reject that request at validation, before any work writes.
  let consecutive=0;
  await expect.poll(async()=>{
    const probe=await page.evaluate(async()=>{
      const res=await fetch('/api/housekeeping/work',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
      return {status:res.status,version:res.headers.get('x-inspection-preview')};
    });
    assert.equal(probe.status,400,'A request without an action or bed must be rejected');
    consecutive=probe.version===label('B',candidate)?consecutive+1:0;return consecutive;
  },{timeout:60000,intervals:[1000,1500]}).toBe(3);
  await expect(boxes).toHaveCount(oldForm?12:40);
  for(const box of await boxes.all())await expect(box).toBeChecked();
  if(oldForm){
    // A previous tab cannot attest to the new bed or room checks. Prove a
    // denied old submission, then require a fresh inspection on the candidate.
    const rejected=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===origin+'/api/housekeeping/work');
    await submit.click();
    const stale=await rejected;
    assert.equal(stale.headers()['x-inspection-preview'],label('B',candidate));
    assert.equal(stale.status(),400);
    const refusal=await stale.json();
    assert.equal(refusal.acceptanceStandard,'DORM_BED_V1');
    assert.ok(refusal.missingAcceptanceCriteria.length>0&&!refusal.committed);
    await reloadVersion(page,label('B',candidate));
    const unchanged=await control('refresh',...current);
    assert.equal(unchanged.id,target.id);
    assert.equal(unchanged.revision,target.revision);
    assert.equal(unchanged.completed,candidateLedger.completed);
    assert.equal(await count(summary),candidateLedger.completed);
    await expect(targetSummary).toBeVisible({timeout:45000});
    if(!await targetSummary.evaluate(element=>element.parentElement.open))await targetSummary.click();
    await expect(boxes).toHaveCount(40,{timeout:15000});
    for(const box of await boxes.all())await box.check();
    await expect(submit).toBeEnabled();
  }
  const fault=process.env.INSPECTION_NEGATIVE_CONTROL==='1';
  if(fault)await page.route('**/api/housekeeping/work',route=>route.request().method()==='POST'?route.fulfill({status:503,body:'Controlled preview save failure'}):route.continue());
  let submissions=0;
  page.on('request',r=>{if(r.method()==='POST'&&r.url()===origin+'/api/housekeeping/work')submissions++});
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===origin+'/api/housekeeping/work',{timeout:45000});
  await submit.click({timeout:60000});
  const saved=await response;
  if(saved.status()!==200){
    const failure=await saved.json().catch(()=>({}));
    throw Error('Inspection save returned '+saved.status()+', committed='+String(failure.committed)+': '+String(failure.error||'No detail').slice(0,320));
  }
  assert.equal(saved.headers()['x-inspection-preview'],label('B',candidate));
  const result=await saved.json();assert(result.ok&&result.committed&&result.workState?.status==='VERIFIED');
  await expect(page.getByTestId('inspection-save-feedback')).toContainText(/Saved and confirmed/i,{timeout:45000});
  const after=new RegExp('\\b'+(candidateLedger.completed+1)+' inspections? completed today\\b','i');
  await reloadVersion(page,label('B',candidate));await expect(summary).toContainText(after,{timeout:45000});
  await expect(submit).toHaveCount(0);
  const overview=staffSaves?await owner.newPage():await login(owner,'01',pins.ownerPin);await overview.goto('/operations/overview');
  const independent=overview.getByTestId('overview-inspection-day-summary').locator('strong');
  await expect(independent).toContainText(after,{timeout:45000});await reloadVersion(overview,label('B',candidate));
  await expect(independent).toContainText(after,{timeout:45000});
  const read=await owner.request.get('/api/shared/housekeeping-'+target.date,{maxRedirects:0});assert.equal(read.status(),200);
  const row=(await read.json()).state[target.id];assert.equal(row.status,'VERIFIED');assert.equal(row.verifier,'Rehearsal Reception');
  assert.equal(row.acceptance.standard,'DORM_BED_V1');assert.equal(new Set(row.acceptance.criteria).size,28);
  const review=await owner.request.get('/api/housekeeping/dorm',{maxRedirects:0});
  assert.equal(review.status(),200);
  const room=(await review.json()).rooms['room-2'];
  assert.equal(room.by,'Rehearsal Reception');assert.equal(room.workId,target.id);
  assert.equal(room.version,1);assert.equal(new Set(room.checks).size,12);
  assert.equal(submissions,1);console.log('PASS '+candidate+': 28 individual and 12 shared checks saved once and reread by Reception and Owner.');
  }catch(error){if(!staffSaves)throw error;console.error('INSPECTION FAILED',String(error.message).slice(0,420));inspectionFailure=error;}
  let staffSaveFailure=inspectionFailure;
  if(finishStaff){
    try { await finishStaff(label('B',candidate)); }
    catch(error) { staffSaveFailure=error; }
  }
  if(staffSaveFailure)throw staffSaveFailure;
}finally{
  try{if(prepared)await control('close',...current)}finally{await browser.close()}
}
