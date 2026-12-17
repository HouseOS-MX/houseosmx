import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {basename,dirname} from 'node:path';
const property='8335835769864192';
async function login(page,baseURL,userCode,pin){const r=await page.request.post('/api/auth/login',{data:{userCode,pin}});expect(r.ok(),await r.text()).toBe(true);const cookie=r.headers()['set-cookie'].match(/(?:^|,\s*)houseos_session=([^;]+)/);await page.context().addCookies([{name:'houseos_session',value:cookie[1],url:baseURL,httpOnly:true,sameSite:'Lax'}]);}
async function createStaff(owner,role,name){
 const users=await (await owner.request.get('/api/auth/users')).json(),userCode=users.nextUserCode;
 const created=await owner.request.post('/api/auth/users',{data:{displayName:name+' '+userCode,role,userCode,pin:'7755',permissions:'ROLE_DEFAULT',properties:[property]}});expect(created.ok(),await created.text()).toBe(true);const {user}=await created.json();
 const personResponse=await owner.request.post('/api/people',{data:{action:'CREATE',person:{name:user.displayName,primaryFunction:role==='Reception'?'Front Desk':'Maintenance',functions:[role==='Reception'?'Front Desk':'Maintenance']}}});expect(personResponse.ok(),await personResponse.text()).toBe(true);const {person}=await personResponse.json();
 const linked=await owner.request.post('/api/people',{data:{userId:user.id,personId:person.id}});expect(linked.ok(),await linked.text()).toBe(true);return {user,person};
}
for(const {viewport,navigationFault} of [{viewport:{width:1280,height:950},navigationFault:false},{viewport:{width:390,height:844},navigationFault:false},{viewport:{width:390,height:844},navigationFault:true}])test(`named guest handoff survives save, recipient acceptance and Reception reload at ${viewport.width}${navigationFault?" with client navigation unavailable":""}`,async({browser,baseURL},testInfo)=>{
 const owner=await browser.newContext({baseURL}),desk=await browser.newContext({baseURL,viewport}),receiver=await browser.newContext({baseURL,viewport,hasTouch:viewport.width===390});
 const samples={viewport,clientConnection:viewport.width===390?'100ms latency / 200KBps download / 80KBps upload':'normal local',role:'Reception → Maintenance',postCount:0};
 let release;
 try{
  console.log('HANDOFF_STAGE','bootstrap');
  const op=await owner.newPage();const boot=await op.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});expect([200,409]).toContain(boot.status());await login(op,baseURL,'01','2468');
  await op.goto('/app');await expect.poll(async()=>{const r=await op.request.get('/api/shared/house?metadata=1');return r.ok()?(await r.json()).revision:0;}).toBeGreaterThan(0);
  console.log('HANDOFF_STAGE','create synthetic people');
  const sender=await createStaff(op,'Reception','Synthetic route sender'),target=await createStaff(op,'Maintenance','Synthetic route recipient');
  const created=await op.request.post('/api/guest-care',{data:{action:'CREATE',requestId:randomUUID(),guest:'Synthetic route guest '+randomUUID(),reservationID:'SYNTHETIC-HANDOFF',category:'Guest complaint',severity:'medium',detail:'Synthetic service setup needs an operational check.',guestOwner:'Reception',opsOwner:'Reception'}});
  const createdBody=await created.json();expect(createdBody.ok,createdBody.error).toBe(true);const row=createdBody.caseRecord;
  console.log('HANDOFF_STAGE','create and start case');
  const page=await desk.newPage(),recipient=await receiver.newPage();await login(page,baseURL,sender.user.userCode,'7755');await login(recipient,baseURL,target.user.userCode,'7755');
  const start=await page.request.post('/api/guest-care',{data:{id:row.id,action:'START_CARE',operationId:randomUUID(),expectedVersion:0}});expect((await start.json()).ok).toBe(true);
  if(viewport.width===390){
   // Disposable historical fixture: old routing recorded Waiting Ops without a
   // named handoff. Preserve its real synthetic intake/start-care history.
   const file=process.env.HOUSEOS_DB_PATH;expect(basename(dirname(file)).startsWith('houseos-e2e-')).toBe(true);const db=new DatabaseSync(file);
   try{const before=db.prepare("select revision,state_json from shared_documents where scope='house'").get(),state=JSON.parse(before.state_json),found=state.guestCases.find(c=>c.id===row.id);expect(found.status).toBe('RECOVERY_IN_PROGRESS');found.status='WAITING_OPS';found.operationalOutcome='UNCONFIRMED';expect(db.prepare("update shared_documents set revision=revision+1,state_json=? where scope='house' and revision=?").run(JSON.stringify(state),before.revision).changes).toBe(1);}finally{db.close();}
  }
  if(viewport.width===390){const cdp=await desk.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:100,downloadThroughput:200*1024,uploadThroughput:80*1024});}
  const routeLabel=viewport.width===390?'Assign operational recipient':'Route cause';
  const open=Date.now();await page.goto('/app');const card=page.locator(`[data-guest-action-id="${row.id}"]`);await expect(card.getByRole('button',{name:routeLabel,exact:true})).toBeVisible();samples.openUsableMs=Date.now()-open;
  console.log('HANDOFF_STAGE','open route form');
  const routeAction=card.getByRole('button',{name:routeLabel,exact:true});
  await routeAction.scrollIntoViewIfNeeded();
  expect(await routeAction.evaluate(button=>{const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return hit===button||button.contains(hit);}),'Normal pointer target must not be covered by fixed mobile chrome').toBe(true);
  await routeAction.click();await card.getByLabel('Send operational work to').selectOption(target.person.id);await card.getByLabel('Operational work required').fill('Check the service setup and tell Front Desk what has been corrected.');
  let started=0,postStart=0,postEnd=0,readStart=0,readEnd=0;
  page.on('request',req=>{const url=new URL(req.url());if(req.method()==='POST'&&url.pathname==='/api/guest-care'&&req.postDataJSON().action==='ROUTE_OPERATIONAL_CAUSE'){samples.postCount++;postStart=Date.now();}if(req.method()==='GET'&&url.pathname==='/api/guest-care'&&url.searchParams.get('caseId')===row.id)readStart=Date.now();});
  page.on('response',res=>{const req=res.request(),url=new URL(res.url());if(req.method()==='POST'&&url.pathname==='/api/guest-care'&&req.postDataJSON().action==='ROUTE_OPERATIONAL_CAUSE')postEnd=Date.now();if(req.method()==='GET'&&url.pathname==='/api/guest-care'&&url.searchParams.get('caseId')===row.id)readEnd=Date.now();});
  page.on('response',async res=>{if(new URL(res.url()).pathname==='/api/guest-care'&&res.request().method()==='POST'){const body=await res.json().catch(()=>({}));console.log('HANDOFF_POST_RESULT',JSON.stringify({status:res.status(),ok:body.ok,error:body.error,handoffConfirmed:body.handoff?.confirmed}));}});
  const send=card.getByRole('button',{name:'Send operational handoff',exact:true});
  // A fast save can finish before the runner observes the transient Sending label.
  // Both states are truthful feedback; the durable confirmation is still required below.
  const visibleFeedback=card.getByRole('button',{name:'Sending handoff…'}).or(page.getByText(/Handoff confirmed\. Recipient acceptance pending/)).first().waitFor({state:'visible',timeout:10000});
  started=Date.now();await send.click();await visibleFeedback;samples.immediateFeedbackMs=Date.now()-started;samples.firstFeedbackBasis='Sending or canonically confirmed';
  console.log('HANDOFF_STAGE','save feedback');
  try{await expect(page.getByText(/Handoff confirmed\. Recipient acceptance pending/)).toBeVisible({timeout:15000});}catch(error){console.log('HANDOFF_CURRENT_UI',await card.innerText());throw error;}
  console.log('HANDOFF_STAGE','confirmed');samples.confirmedMs=Date.now()-started;samples.postMs=postEnd-postStart;samples.readbackMs=readEnd-readStart;samples.responseHoldIncluded=false;
  expect(samples.postCount).toBe(1);await expect(card).toContainText('Sent · acceptance pending');await expect(card.getByRole('button',{name:'Record restoration',exact:true})).toBeVisible();await page.reload();await expect(card).toContainText(target.user.displayName);await expect(card).toContainText('Sent · acceptance pending');
  console.log('HANDOFF_STAGE','Reception reopen confirmed');
  const saved=(await (await page.request.get('/api/guest-care?caseId='+row.id)).json()).caseRecord,taskId=saved.operationalHandoff.requirementId;
  await recipient.goto('/operations/staff-overview');const notification=recipient.getByRole('region',{name:'Your handover'}); // Native section may not expose region; use its visible text below.
  await expect(recipient.getByText(/handover.*awaiting your acceptance/i)).toBeVisible();
  console.log('HANDOFF_STAGE','recipient notification visible');
  if(navigationFault){
   // The assigned task must remain reachable if an optional client-navigation
   // prefetch stalls. Native document navigation is deliberately left available.
   let resume;const gate=new Promise(resolve=>{resume=resolve;});release=resume;
   await recipient.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.pathname.startsWith('/operations/staff-overview/handoff/')&&(req.headers().rsc==='1'||url.searchParams.has('_rsc'))){await gate;await route.abort().catch(()=>{});}else await route.continue();});
  }
  await recipient.getByRole('link',{name:/Review your handover/}).click();await expect(recipient.getByText('Guest case operational handoff',{exact:true})).toBeVisible();const workLink=recipient.locator(`a[href="/operations/staff-overview/handoff/${taskId}"]`);if(viewport.width===390)await workLink.tap();else{await workLink.focus();await workLink.press("Enter");}
  console.log('HANDOFF_STAGE','assigned work open');
  await expect(recipient).toHaveURL(new RegExp('/operations/staff-overview/handoff/'+taskId+'$')); 
  try{await expect(recipient.getByText('Check the service setup and tell Front Desk what has been corrected.',{exact:true})).toBeVisible();}catch(error){console.log('HANDOFF_WORK_DIAGNOSTIC',JSON.stringify({url:recipient.url(),visible:await recipient.locator('main').innerText().catch(()=>''),saved:await (await recipient.request.get('/api/guest-care/handoff?taskId='+taskId)).json()}));throw error;}
  const acceptStart=Date.now();await recipient.getByRole('button',{name:'Accept handoff',exact:true}).click();await expect(recipient.getByText(/Acceptance confirmed\./)).toBeVisible();samples.acceptanceConfirmedMs=Date.now()-acceptStart;
  await recipient.reload();await expect(recipient.getByText(new RegExp('Accepted by '+target.user.displayName))).toBeVisible();
  await page.reload();await expect(card.getByText(new RegExp('Accepted by '+target.user.displayName))).toBeVisible();await expect(card).toContainText('Mexico City time');
  const final=(await (await page.request.get('/api/guest-care?caseId='+row.id)).json()).caseRecord;expect(final.status).toBe('WAITING_OPS');expect(final.guestOwner).toBe('Reception');expect(final.guestOutcome).toBe('UNKNOWN');expect(final.operationalOutcome).toBe('UNCONFIRMED');expect(final.lifecycleHistory.filter(e=>e.action==='ROUTE_OPERATIONAL_CAUSE')).toHaveLength(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);expect(await recipient.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await page.screenshot({path:testInfo.outputPath('front-desk-'+viewport.width+'.png'),fullPage:true});await recipient.screenshot({path:testInfo.outputPath('recipient-'+viewport.width+'.png'),fullPage:true});
  await testInfo.attach('native-stage-timings',{body:JSON.stringify(samples,null,2),contentType:'application/json'});console.log('HANDOFF_NATIVE_TIMING',JSON.stringify(samples));
 }finally{release?.();await Promise.all([owner.close(),desk.close(),receiver.close()]);}
});
