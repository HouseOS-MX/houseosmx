import {finishSafetyResponse} from './safety-fixture.mjs';
import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",pin:"2468"};

async function bootstrapOwner(page){
  let response=await page.request.post("/api/auth/bootstrap",{data:owner});
  if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:"01",pin:owner.pin}});
  expect(response.ok(),"fresh E2E owner bootstrap").toBeTruthy();
  // The production build correctly marks the session cookie Secure. The CI
  // browser runs on localhost HTTP, so mirror the exact token into the local
  // browser context without weakening production cookie settings.
  const setCookie=response.headers()["set-cookie"]||"";
  const token=setCookie.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token,"bootstrap session token").toBeTruthy();
  await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}
async function getShared(page,scope){
  const response=await page.request.get(`/api/shared/${scope}`,{headers:{"cache-control":"no-store"}});
  expect(response.ok(),`GET shared ${scope}`).toBeTruthy();
  return response.json();
}
async function putShared(page,scope,envelope,state){
  const response=await page.request.put(`/api/shared/${scope}`,{data:{state,expectedRevision:envelope.revision}});
  expect(response.ok(),`PUT shared ${scope}`).toBeTruthy();
  return response.json();
}
async function queue(page){
  const response=await page.request.get("/api/control/queue",{headers:{"cache-control":"no-store"}});
  expect(response.ok(),"canonical Control Queue").toBeTruthy();
  const data=await response.json();
  expect(data.ok).toBe(true);
  return data;
}
async function guestCare(page,data){
  if(data.id){const response=await page.request.get("/api/guest-care");const row=(await response.json()).cases.find(x=>x.id===data.id);data={...data,operationId:crypto.randomUUID(),expectedVersion:row?.lifecycleVersion??0};}
  const response=await page.request.post("/api/guest-care",{data});
  expect(response.ok(),`guest care ${data.action}`).toBeTruthy();
  const body=await response.json();
  expect(body.ok).toBe(true);
  return body;
}
async function initializeSharedState(page){
  await page.goto("/operations");
  await expect.poll(async()=>Boolean((await getShared(page,"house")).state),{timeout:15_000}).toBe(true);
  await expect.poll(async()=>Boolean((await getShared(page,"tools")).state),{timeout:15_000}).toBe(true);
}

async function installE2EPolicyAndTruth(page){
  const toolsEnvelope=await getShared(page,"tools");
  const tools=toolsEnvelope.state;
  const checklist={
    id:"cl-e2e-bedbug",
    title:"E2E bed bug response",
    area:"Guest Care",
    version:1,
    status:"PUBLISHED",
    owner:"Operations",
    changeNote:"Browser E2E fixture",
    items:[{
      id:"cli-e2e-bedbug",
      task:"Verify E2E guest recovery",
      outcome:"E2E guest recovery is verified complete.",
      criteria:["Recorded case is controlled","Outcome is independently verified"],
      evidence:"INSPECTION",
      verification:"INDEPENDENT",
    }],
  };
  const standard={
    id:"std-e2e-bedbug",
    title:"E2E critical bed bug recovery",
    area:"Guest Care",
    version:1,
    status:"PUBLISHED",
    owner:"Operations",
    intent:"Prove executable Standard predicates bind only matching truth.",
    criteria:["Severity qualifies","Category is Bed Bugs"],
    evidence:"Inspection",
    verifier:"Independent",
    frequency:"On matching source truth",
    failureResponse:"Requirement remains open until verified.",
    changeNote:"Browser E2E fixture",
    execution:{
      enabled:true,
      trigger:"GUEST_CASE",
      conditions:[
        {field:"severity",operator:"IN",value:"high, critical"},
        {field:"category",operator:"EQ",value:"Bed Bugs"},
      ],
      checklistId:"cl-e2e-bedbug",
      requiredOutcome:"E2E guest recovery is verified complete.",
      ownerFunction:"Front Desk",
      evidencePolicy:["INSPECTION"],
      verificationPolicy:"INDEPENDENT",
      independentVerification:true,
      deadline:{source:"NONE"},
      escalation:[],
    },
  };
  const event={id:"EVT-E2E-COMMAND",title:"E2E Event Command",type:"EVENT",date:"2099-01-02",start:"19:00",end:"21:00",location:"E2E Terrace",owner:"Activities",status:"PUBLISHED",guestFacing:true,promise:"E2E event promise"};
  const plan={id:"PLAN-E2E-COMMAND",eventId:event.id,status:"PUBLISHED",intention:"Prove per-event Command",guestPromise:"E2E event promise",dependencies:["E2E dependency"],contingencies:["E2E contingency"],contentCapture:["E2E capture"],closeConditions:["E2E close"],notes:"Browser E2E fixture"};
  await putShared(page,"tools",toolsEnvelope,{
    ...tools,
    checklists:[...tools.checklists.filter(row=>row.id!==checklist.id),checklist],
    standards:[...tools.standards.filter(row=>row.id!==standard.id),standard],
    calendarEvents:[...tools.calendarEvents.filter(row=>row.id!==event.id),event],
    eventPlans:[...tools.eventPlans.filter(row=>row.id!==plan.id),plan],
  });

  const bedbug=(await guestCare(page,{action:"CREATE",guest:"E2E Bed Bug Guest",reservationID:`E2E-R-BEDBUG-${Date.now()}`,category:"Bed Bugs",severity:"high",detail:"E2E qualifying guest case",immediateAction:"Recorded through canonical Guest Care API",guestOwner:"Reception",opsOwner:"Reception"})).caseRecord;
  await finishSafetyResponse(page,bedbug.id,'Bed Bugs');
  const noise=(await guestCare(page,{action:"CREATE",guest:"E2E Noise Guest",reservationID:`E2E-R-NOISE-${Date.now()}`,category:"Noise",severity:"low",detail:"E2E non-qualifying guest case",immediateAction:"Recorded through canonical Guest Care API",guestOwner:"Reception",opsOwner:"Reception"})).caseRecord;
  return{bedbugId:bedbug.id,noiseId:noise.id};
}


test('rejected shared writes recover canonical sync sequentially',async({page})=>{
 await bootstrapOwner(page);await initializeSharedState(page);
 const {bedbugId}=await installE2EPolicyAndTruth(page);const control=await queue(page);const req=control.items.find(x=>x.sourceRef===bedbugId);
 await page.goto('/operations/requirements/'+req.requirementId);
 await expect(page.getByRole('button',{name:'Start recovery work'})).toBeEnabled();
 const trace=[];
 for(const rejectedStatus of [403,409,503]) for(const scenario of [{scope:'house',url:'/operations/requirements/'+req.requirementId,action:async()=>page.getByRole('button',{name:'Start recovery work'}).click()},{scope:'tools',url:'/tools/events?event=EVT-E2E-COMMAND',action:async()=>{await page.getByLabel('Intention',{exact:true}).fill('Synthetic rejected Tools edit');await page.getByRole('button',{name:'Save draft',exact:true}).click();}}]){
  await page.goto(scenario.url);const badge=page.locator('[title^="'+(scenario.scope==='house'?'House':'Tools')+' revision"]');
  await expect(badge).toContainText('SHARED');const before=await getShared(page,scenario.scope);const canonical=rejectedStatus===409?{...before,revision:before.revision+1}:before;
  await page.route('**/api/shared/'+scenario.scope+'*',async route=>{if(route.request().method()!=='PUT')return route.fulfill({json:canonical});const data=route.request().postDataJSON();trace.push({scope:scenario.scope,method:'PUT',expectedRevision:data.expectedRevision,response:rejectedStatus,error:'SYNTHETIC denied write'});return route.fulfill({status:rejectedStatus,json:{error:'SYNTHETIC denied write',...(rejectedStatus===409?{current:canonical}:{})}});});
  const rejected=page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname==='/api/shared/'+scenario.scope&&r.status()===rejectedStatus);await scenario.action();await rejected;await expect(badge).toContainText(rejectedStatus===503?'OFFLINE':'SHARED');console.log('REJECTED_WRITE_OBSERVED '+JSON.stringify({scope:scenario.scope,status:rejectedStatus,alerts:await page.getByRole('alert').allTextContents()}));const feedback=rejectedStatus===503?'save is unconfirmed':'SYNTHETIC denied write';await expect(page.getByRole('alert').filter({hasText:feedback}).first()).toBeVisible();await expect(badge).toContainText(rejectedStatus===503?'OFFLINE':'SHARED');await expect(badge).not.toContainText('QUEUED');expect((await getShared(page,scenario.scope)).state).toEqual(before.state);
  trace.push({scope:scenario.scope,afterResponse:await badge.innerText(),canonicalRevision:(await getShared(page,scenario.scope)).revision,beforeRevision:before.revision});
  if(scenario.scope==='tools'){
   const save=page.getByRole('button',{name:'Save draft',exact:true});await expect(page.getByLabel('Intention',{exact:true})).toHaveValue('Synthetic rejected Tools edit');
   const originalWrites=trace.filter(row=>row.scope==='tools'&&row.method==='PUT').length;
   if(rejectedStatus===403)await expect(save).toBeEnabled();
   else if(rejectedStatus===409){
    // The automatic saved read proves a higher revision. The rejected command
    // cannot land later. Review must keep the edit and never replay the PUT.
    const rejectedWrite=trace.filter(row=>row.scope==='tools'&&row.method==='PUT').at(-1);
    expect(canonical.revision).toBeGreaterThan(rejectedWrite.expectedRevision);
    await expect(page.getByRole('region',{name:'Builder save recovery',exact:true})).not.toBeVisible();
    await expect(page.getByRole('alert').filter({hasText:'Not saved.'})).toBeVisible();
    await page.getByRole('button',{name:'Review latest plan',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'Saved changes combined with your draft'})).toBeVisible();
    await expect(page.getByLabel('Intention',{exact:true})).toHaveValue('Synthetic rejected Tools edit');
    await expect(save).toBeEnabled();
   }else{
    await expect(save).toBeDisabled();
    await page.getByRole('button',{name:'Check saved brief',exact:true}).click();
    await expect(page.getByRole('region',{name:'Builder save recovery',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Review latest plan',exact:true})).not.toBeVisible();
    await expect(save).toBeDisabled();
   }
   expect(trace.filter(row=>row.scope==='tools'&&row.method==='PUT')).toHaveLength(originalWrites);
  }
  await page.reload();await expect(badge).toContainText('SHARED');
  if(scenario.scope==='tools'){
   await expect(page.getByLabel('Intention',{exact:true})).toHaveValue('Synthetic rejected Tools edit');
   if(rejectedStatus===503){await expect(page.getByRole('button',{name:'Save draft',exact:true})).toBeDisabled();await expect(page.getByRole('region',{name:'Builder save recovery',exact:true})).toBeVisible();}
  }
  trace.push({scope:scenario.scope,afterReload:await badge.innerText()});
  await page.unroute('**/api/shared/'+scenario.scope+'*');
 }
 console.log('SYNC_REGRESSION '+JSON.stringify(trace));
});
