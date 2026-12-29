import {finishSafetyResponse} from './safety-fixture.mjs';
import {test,expect} from "@playwright/test";
import {scheduleFixture,completeSchedule} from './schedule-fixture.mjs';
import {DatabaseSync} from "node:sqlite";

const owner={displayName:"E2E Owner",pin:"2468"};

async function bootstrapOwner(page){
  const response=await page.request.post("/api/auth/bootstrap",{data:owner});
  expect(response.ok(),"fresh E2E owner bootstrap").toBeTruthy();
  // The real server write must be visible in the setup/worker database too.
  expect(process.env.HOUSEOS_DB_PATH).toBe(process.env.HOUSEOS_E2E_SEEDED_DB);
  const db=new DatabaseSync(process.env.HOUSEOS_DB_PATH,{readOnly:true});
  try{expect(db.prepare("SELECT id FROM users WHERE user_code='01'").get()?.id).toBe((await response.json()).user.id);}finally{db.close();}
  // The production build correctly marks the session cookie Secure. The CI
  // browser runs on localhost HTTP, so mirror the exact token into the local
  // browser context without weakening production cookie settings.
  const setCookie=response.headers()["set-cookie"]||"";
  const token=setCookie.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token,"bootstrap session token").toBeTruthy();
  await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}
async function loginOwner(page){
  const response=await page.request.post("/api/auth/login",{data:{userCode:"01",pin:owner.pin}});
  expect(response.ok(),"existing E2E owner login").toBeTruthy();
  const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token,"owner session token").toBeTruthy();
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
  const activityStandard={id:"std-e2e-mother-funkers-v1",title:"E2E Mother Funkers Standard",area:"Activities",version:1,status:"PUBLISHED",owner:"Management",intent:"Prove weekly recurrence through the operator surface.",criteria:["Safe weekly operation"],evidence:"Event Command",verifier:"Management",frequency:"Weekly",failureResponse:"Pause and review.",changeNote:"Browser E2E fixture",activityDefinition:{activityKey:"e2e-mother-funkers",title:"E2E Mother Funkers",start:"20:00",end:"23:00",location:"E2E Rooftop",owner:"Activities",expectedAttendance:40,capacity:50,ticketPrice:100,intention:"Run a controlled weekly social.",guestPromise:"A hosted live-music night.",propertyExpression:"Hosted with E2E Apapacho warmth.",experienceStandards:["Every guest is introduced"],antiStandards:["An anonymous nightclub"],decisionRules:["Pause admission at safe capacity"],successMeasures:[{id:"e2e-attendance",name:"Attendance",unit:"guests",metric:"manual",target:40,explanation:"",successThreshold:"At least 40",planningAssumptions:"Dry weather"}],dependencies:["Bar ready"],contingencies:["Indoor fallback"],contentCapture:["One recap"],closeConditions:["House restored"],departmentWork:[{id:"e2e-activity-work",department:"Activities",task:"Host activity",status:"OPEN"}],notes:"Browser recurrence fixture."}};
  const event={id:"EVT-E2E-COMMAND",title:"E2E Event Command",type:"EVENT",date:"2099-01-02",start:"19:00",end:"21:00",location:"E2E Terrace",owner:"Activities",status:"PUBLISHED",guestFacing:true,promise:"E2E event promise"};
  const plan={id:"PLAN-E2E-COMMAND",eventId:event.id,status:"PUBLISHED",intention:"Prove per-event Command",guestPromise:"E2E event promise",dependencies:["E2E dependency"],contingencies:["E2E contingency"],contentCapture:["E2E capture"],closeConditions:["E2E close"],notes:"Browser E2E fixture"};
  await putShared(page,"tools",toolsEnvelope,{
    ...tools,
    checklists:[...tools.checklists.filter(row=>row.id!==checklist.id),checklist],
    standards:[...tools.standards.filter(row=>![standard.id,activityStandard.id].includes(row.id)),standard,activityStandard],
    calendarEvents:[...tools.calendarEvents.filter(row=>row.id!==event.id),event],
    eventPlans:[...tools.eventPlans.filter(row=>row.id!==plan.id),plan],
  });

  const bedbug=(await guestCare(page,{action:"CREATE",guest:"E2E Bed Bug Guest",reservationID:`E2E-R-BEDBUG-${Date.now()}`,category:"Bed Bugs",severity:"high",detail:"E2E qualifying guest case",immediateAction:"Recorded through canonical Guest Care API",guestOwner:"Reception",opsOwner:"Reception"})).caseRecord;
  await finishSafetyResponse(page,bedbug.id,'Bed Bugs');
  const noise=(await guestCare(page,{action:"CREATE",guest:"E2E Noise Guest",reservationID:`E2E-R-NOISE-${Date.now()}`,category:"Noise",severity:"low",detail:"E2E non-qualifying guest case",immediateAction:"Recorded through canonical Guest Care API",guestOwner:"Reception",opsOwner:"Reception"})).caseRecord;
  return{bedbugId:bedbug.id,noiseId:noise.id,activityStandardId:activityStandard.id};
}

test.describe.serial("House OS canonical operating loop",()=>{
  test("browser proves canonical requirements, recovery lifecycle, publishing, navigation and history",async({page})=>{
    await bootstrapOwner(page);
    await initializeSharedState(page);
    const {bedbugId,noiseId}=await installE2EPolicyAndTruth(page);

    // Standard predicate → Requirement → Work.
    let control=await queue(page);
    const matched=control.items.find(item=>item.sourceRef===bedbugId);
    const negative=control.items.find(item=>item.sourceRef===noiseId);
    expect(matched).toBeTruthy();
    expect(matched.standardId).toBe("std-e2e-bedbug");
    expect(matched.policySource).toBe("PUBLISHED_STANDARD");
    expect(negative).toBeTruthy();
    expect(negative.standardId).toBeFalsy();

    let houseEnvelope=await getShared(page,"house");
    const requirementTask=houseEnvelope.state.tasks.find(task=>task.requirementId===matched.requirementId&&task.source==="REQUIREMENT");
    expect(requirementTask,"Requirement checklist materialized into canonical work").toBeTruthy();

    // Deeper House must render retained canonical state without needing to run
    // another reconciliation pass as part of its read request.
    await page.goto("/operations/automation");
    await expect(page.getByRole("heading",{name:"Deeper House"})).toBeVisible();
    await expect(page.getByText("E2E guest recovery is verified complete.").first()).toBeVisible();
    const full=await (await page.request.get("/api/deeper-house")).json();
    const compact=await (await page.request.get("/api/deeper-house?view=risk-count")).json();
    const complete=full.currentRelevance.status==="ESTABLISHED"&&full.currentRelevance.uncertain===0;
    expect(compact.atRisk).toBe(full.attentionSummary.atRisk||complete?full.attentionSummary.atRisk:null);
    expect(Object.keys(compact).sort()).toEqual(["asOf","atRisk"]);

    await expect(page.getByRole("heading",{name:"Required outcomes"})).toBeVisible();
    await page.getByText("Patterns and operating context",{exact:true}).click();
    await expect(page.getByRole("heading",{name:"House OS understands"})).toBeVisible();

    await page.goto(`/operations/requirements/${encodeURIComponent(matched.requirementId)}`);
    await expect(page.getByText("E2E critical bed bug recovery")).toBeVisible();
    await expect(page.getByText("E2E guest recovery is verified complete.").first()).toBeVisible();
    await expect(page.getByText("Permanent operational history")).toBeVisible();

    // W3.4 browser acceptance: operational restoration never manufactures guest recovery.
    await guestCare(page,{action:"START_CARE",id:bedbugId});
    const recipientResponse=await page.request.post('/api/people',{data:{action:'CREATE',person:{name:'E2E operational cause recipient',primaryFunction:'Maintenance',functions:['Maintenance']}}});
    expect(recipientResponse.ok(),await recipientResponse.text()).toBe(true);
    const recipient=(await recipientResponse.json()).person;
    const users=(await (await page.request.get('/api/auth/users')).json());
    const recipientAccess=await page.request.post('/api/auth/users',{data:{personId:recipient.id,displayName:recipient.name,userCode:users.nextUserCode,pin:'7755',role:'Maintenance',permissions:'ROLE_DEFAULT',properties:['8335835769864192']}});
    expect(recipientAccess.ok(),await recipientAccess.text()).toBe(true);
    const routed=await guestCare(page,{action:"ROUTE_OPERATIONAL_CAUSE",id:bedbugId,recipientPersonId:recipient.id,instruction:'Investigate the recorded operational cause; retain containment and independent verification.'});
    expect(routed.handoff.confirmed).toBe(true);
    expect(routed.caseRecord.containment).toBe(true);
    expect(routed.caseRecord.guestOwner).toBe('Reception');
    expect(routed.caseRecord.operationalOutcome).toBe('UNCONFIRMED');
    const firstFollowUp=new Date(Date.now()+60*60_000).toISOString();
    await guestCare(page,{action:"MARK_OPERATIONAL_RESTORED",id:bedbugId,note:"E2E operational cause physically restored",followUpDue:firstFollowUp});
    control=await queue(page);
    expect(control.items.find(item=>item.requirementId===matched.requirementId)?.status).not.toBe("VERIFIED");

    // A failed guest follow-up remains a failed/open recovery obligation.
    const secondFollowUp=new Date(Date.now()+2*60*60_000).toISOString();
    await guestCare(page,{action:"COMPLETE_FOLLOW_UP",id:bedbugId,outcome:"NOT_RECOVERED",note:"Guest confirms the stay is still not recovered",nextFollowUpDue:secondFollowUp});
    control=await queue(page);
    expect(control.items.find(item=>item.requirementId===matched.requirementId)?.status).toBe("REJECTED");
    let guestState=(await page.request.get("/api/guest-care",{headers:{"cache-control":"no-store"}}));
    expect(guestState.ok()).toBeTruthy();
    let guestCases=(await guestState.json()).cases;
    expect(guestCases.find(row=>row.id===bedbugId)?.status).toBe("FOLLOW_UP_PENDING");
    expect(guestCases.find(row=>row.id===bedbugId)?.guestOutcome).toBe("NOT_RECOVERED");

    // Positive guest confirmation is necessary, but governed checklist work is also required.
    await guestCare(page,{action:"COMPLETE_FOLLOW_UP",id:bedbugId,outcome:"RECOVERED",note:"Guest explicitly confirms recovery"});
    control=await queue(page);
    expect(control.items.find(item=>item.requirementId===matched.requirementId)?.status).toBe("WAITING_VERIFICATION");

    // Submit through the operator controls. Verification uses a separate authorized identity.
    // The fixture above changes canonical House state through API requests while
    // this requirement page remains mounted. Reload at that boundary so the UI
    // action starts from the newly retained canonical revision, then prove the
    // shared-state provider is ready before exercising the operator control.
    await page.reload();
    await expect(page.locator(".tool-status").filter({hasText:"HOUSE SHARED"})).toBeVisible();
    const startRecovery=page.getByRole("button",{name:"Start recovery work"});
    await expect(startRecovery).toBeEnabled();
    await startRecovery.click();
    await expect.poll(async()=>(await getShared(page,"house")).state.tasks.find(task=>task.id===requirementTask.id)?.status).toBe("IN_PROGRESS");
    await page.getByLabel("Recovery evidence").fill("E2E-EVIDENCE-1");
    await page.getByRole("button",{name:"Attach evidence"}).click();
    await expect.poll(async()=>(await getShared(page,"house")).state.tasks.find(task=>task.id===requirementTask.id)?.evidence).toContain("E2E-EVIDENCE-1");
    await page.getByRole("button",{name:"Submit recovery work"}).click();
    await expect.poll(async()=>(await getShared(page,"house")).state.tasks.find(task=>task.id===requirementTask.id)?.status).toBe("SUBMITTED");
    houseEnvelope=await getShared(page,"house");
    const self=await page.request.post("/api/guest-care/tasks/verify",{data:{id:requirementTask.id,expectedRevision:houseEnvelope.revision}});
    expect(self.status()).toBe(403);
    const created=await page.request.post("/api/auth/users",{data:{displayName:"E2E independent recovery verifier",userCode:"88",pin:"8642",role:"Reception",permissions:["GUEST_CASE_CLOSE","HOUSE_OVERVIEW_VIEW","FRONT_DESK_VIEW"],properties:["8335835769864192"]}});
    expect(created.ok()).toBeTruthy();
  const verificationContext=await page.context().browser().newContext({baseURL:test.info().project.use.baseURL});
    const verifierPage=await verificationContext.newPage();
    const login=await verifierPage.request.post("/api/auth/login",{data:{userCode:"88",pin:"8642"}});
    expect(login.ok()).toBeTruthy();
    const verifierToken=login.headers()["set-cookie"].match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
    await verificationContext.addCookies([{name:"houseos_session",value:verifierToken,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
    await verifierPage.goto(`/operations/requirements/${encodeURIComponent(matched.requirementId)}`);
    await verifierPage.getByRole("button",{name:"Verify recovery checklist"}).click();
    await expect(verifierPage.getByRole("status")).toContainText("Verification saved");
    await verifierPage.reload();
    await expect(verifierPage.getByText("VERIFIED · E2E independent recovery verifier",{exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByText("VERIFIED · E2E independent recovery verifier",{exact:true})).toBeVisible();
    await verificationContext.close();
    await queue(page);
    const detailResponse=await page.request.get(`/api/requirements/${encodeURIComponent(matched.requirementId)}`);
    expect(detailResponse.ok()).toBeTruthy();
    const detail=await detailResponse.json();
    expect(detail.requirement.status).toBe("VERIFIED");
    expect(detail.requirement.evidenceIds).toContain("E2E-EVIDENCE-1");
    const historyBeforeRollover=detail.events.length;
    expect(historyBeforeRollover).toBeGreaterThanOrEqual(5);

    // 07:00 operating-day rollover changes the day and preserves permanent Requirement history.
    // Daily Brief publication is a separate 07:05+ readiness gate and may correctly
    // return 503 in CI when its own source data is not ready, after rollover succeeded.
    houseEnvelope=await getShared(page,"house");
    // Backdating through the operator API is correctly forbidden. Prepare only
    // this disposable database's old-day fixture, then exercise the real API.
    await page.goto('about:blank'); // Stop background House readers rolling it over first.
    expect(process.env.HOUSEOS_DB_PATH).toBe(process.env.HOUSEOS_E2E_SEEDED_DB);
    const rolloverFixture=new DatabaseSync(process.env.HOUSEOS_DB_PATH);
    try{
      rolloverFixture.prepare("UPDATE shared_documents SET state_json=json_set(state_json,'$.operatingDate',?),revision=revision+1 WHERE scope='house'").run('2000-01-01');
      expect(JSON.parse(rolloverFixture.prepare("SELECT state_json FROM shared_documents WHERE scope='house'").get().state_json).operatingDate).toBe('2000-01-01');
    }finally{rolloverFixture.close();}
    const rolloverResponse=await page.request.post("/api/system/operating-day");
    expect([200,503]).toContain(rolloverResponse.status());
    const rollover=await rolloverResponse.json();
    expect(rollover.stateInitialized).toBe(true);
    expect(rollover.rolledOver).toBe(true);
    const afterRolloverHouse=await getShared(page,"house");
    expect(afterRolloverHouse.state.operatingDate).not.toBe("2000-01-01");
    const afterRollover=await (await page.request.get(`/api/requirements/${encodeURIComponent(matched.requirementId)}`)).json();
    expect(afterRollover.requirement.status).toBe("VERIFIED");
    expect(afterRollover.events.length).toBeGreaterThanOrEqual(historyBeforeRollover);

    // Current responsibility workflow: a missing required assignment blocks
    // publication; filling it normally publishes only the selected future week.
    const schedule=scheduleFixture('E2E-CANONICAL-SCHEDULE');
    await completeSchedule(page,schedule);
    await expect.poll(async()=>(await getShared(page,'tools')).state.scheduleAssignments.some(row=>row.date===schedule.missing.date&&row.personId===schedule.missing.personId)).toBe(true);
    await page.getByRole('button',{name:'Share with team',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'Schedule shared with team.'})).toBeVisible();
    await expect.poll(async()=>(await getShared(page,'tools')).state.schedulePublications?.[schedule.week]?.status).toBe('PUBLISHED');
    await page.getByRole('button',{name:'Next →',exact:true}).click();
    await expect(page.getByRole('button',{name:'Share with team',exact:true})).toBeVisible();
    expect((await getShared(page,'tools')).state.schedulePublications?.[schedule.week]?.status).toBe('PUBLISHED');

    // Canonical Person/access surface resolves the authenticated human.
    await page.goto("/tools/people");
    await expect(page.getByRole("heading",{name:"People",exact:true})).toBeVisible();
    await expect(page.getByText(/E2E Owner/).first()).toBeVisible();
    const peopleResponse=await page.request.get("/api/people");
    expect(peopleResponse.ok()).toBeTruthy();
    const people=await peopleResponse.json();
    const authenticatedPerson=people.people.find(person=>person.displayName==="E2E Owner");
    expect(authenticatedPerson).toBeTruthy();
    expect(authenticatedPerson.auth?.userId).toBeTruthy();

    // Per-event Command is an exact projection of the seeded event instance.
    await page.goto("/operations/events");
    await expect(page.getByText("E2E Event Command")).toBeVisible();
    await page.getByRole("link",{name:"Command",exact:true}).click();
    await expect(page.getByRole("heading",{name:"E2E Event Command"})).toBeVisible();
    await page.locator('#event-brief > summary').click();
    await expect(page.getByText("E2E dependency")).toBeVisible();

    // The common map is static inventory; separate operational room routes remain available.
    await page.goto("/operations/rooms/map");
    await expect(page.getByRole("heading",{name:"House map",exact:true})).toBeVisible();
    const inventoryMap=page.getByRole('region',{name:'House inventory map',exact:true});
    await expect(inventoryMap.locator('[data-room-id="room-23"]')).toBeVisible();
    await expect(inventoryMap.locator('a,button,details,[tabindex],[title]')).toHaveCount(0);
    await page.goto('/operations/rooms/room-23');
    await expect(page).toHaveURL(/\/operations\/rooms\/room-23/);

    // W3 cross-device acceptance: shared evidence is visible from a second page,
    // but human turnover status changes cannot bypass the canonical action endpoint.
    const housekeepingScope="housekeeping-2099-12-31",crossWorkId="E2E-CROSS-DEVICE";
    let hkEnvelope=await getShared(page,housekeepingScope);
    const cleanState=hkEnvelope.state&&typeof hkEnvelope.state==="object"?Object.fromEntries(Object.entries(hkEnvelope.state).filter(([id])=>id!==crossWorkId)):{};
    hkEnvelope=await putShared(page,housekeepingScope,hkEnvelope,cleanState);
    hkEnvelope=await putShared(page,housekeepingScope,hkEnvelope,{...cleanState,[crossWorkId]:{status:"OPEN",evidence:[],updatedAt:"2099-12-31T10:00:00.000Z",updatedBy:"Device A"}});
    const secondPage=await page.context().newPage();
    let secondEnvelope=await getShared(secondPage,housekeepingScope);
    expect(secondEnvelope.state[crossWorkId].status).toBe("OPEN");
    secondEnvelope=await putShared(secondPage,housekeepingScope,secondEnvelope,{...secondEnvelope.state,[crossWorkId]:{...secondEnvelope.state[crossWorkId],evidence:[{id:"E2E-EVIDENCE-X",name:"cross-device.txt",path:null,contentType:"text/plain",size:1,uploadedAt:"2099-12-31T10:01:00.000Z",uploadedBy:"Device B"}],updatedAt:"2099-12-31T10:01:00.000Z",updatedBy:"Device B"}});
    await expect.poll(async()=>((await getShared(page,housekeepingScope)).state[crossWorkId]?.evidence||[]).some(item=>item.id==="E2E-EVIDENCE-X")).toBe(true);
    const bypass=await secondPage.request.put(`/api/shared/${housekeepingScope}`,{data:{state:{...secondEnvelope.state,[crossWorkId]:{...secondEnvelope.state[crossWorkId],status:"IN_PROGRESS",updatedAt:"2099-12-31T10:02:00.000Z"}},expectedRevision:secondEnvelope.revision}});
    expect(bypass.status()).toBe(409);
    expect((await bypass.json()).error).toMatch(/canonical \/api\/housekeeping\/work action path/);
    await secondPage.close();

    // Mobile navigation exposes the core operating loops on a real narrow viewport.
    await page.setViewportSize({width:390,height:844});
    await page.goto("/operations");
    for(const label of ["Home","Work","Rooms","Shift","More"])await expect(page.getByText(label,{exact:true}).last()).toBeVisible();
    await page.getByText("More",{exact:true}).last().click();
    await expect(page.getByText("Requirement overview",{exact:true})).toBeVisible();
  });

  test("management creates a recurring Activity and finds its occurrence after refresh",async({page})=>{
    await loginOwner(page);
    const today=new Date(),nextFriday=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate(),12));
    const daysUntilFriday=(5-nextFriday.getUTCDay()+7)%7||7;nextFriday.setUTCDate(nextFriday.getUTCDate()+daysUntilFriday);
    const recurrenceStart=nextFriday.toISOString().slice(0,10);
    await page.goto("/tools/calendar");
    await page.getByLabel("Published Activity Standard").selectOption({label:"E2E Mother Funkers · v1"});
    await page.getByLabel("Start date").last().fill(recurrenceStart);
    await page.getByRole("button",{name:"Create weekly series"}).click();
    await expect(page.getByRole("status")).toContainText("Recurring Activity saved");
    await page.reload();
    await expect(page.getByText("E2E Mother Funkers",{exact:true}).last()).toBeVisible();
    const recurrenceState=(await getShared(page,"tools")).state;
    const occurrence=recurrenceState.calendarEvents.find(row=>row.recurrenceSeriesId&&row.title==="E2E Mother Funkers");
    expect(occurrence,"generated weekly occurrence").toBeTruthy();
    await page.goto(`/operations/events/${encodeURIComponent(occurrence.id)}`);
    await expect(page.getByRole("heading",{name:"E2E Mother Funkers"})).toBeVisible();
    await page.locator('#event-brief > summary').click();
    await expect(page.locator('#event-brief').getByText("Bar ready")).toBeVisible();
    await expect(page.getByRole("region",{name:"Event overview"})).toContainText("Hosted with E2E Apapacho warmth");
    await expect(page.getByRole("region",{name:"Event results"})).toContainText("40 guests");
  });
});
