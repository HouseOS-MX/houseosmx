import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",pin:"2468"};
const guestCase=(id,category,severity)=>({
  id,
  time:new Date().toISOString(),
  guest:id==="GI-E2E-BEDBUG"?"E2E Bed Bug Guest":"E2E Noise Guest",
  reservationID:id==="GI-E2E-BEDBUG"?"E2E-R-BEDBUG":"E2E-R-NOISE",
  category,
  severity,
  detail:id==="GI-E2E-BEDBUG"?"E2E qualifying guest case":"E2E non-qualifying guest case",
  immediateAction:"Recorded in E2E source truth",
  guestOwner:"Reception",
  opsOwner:"Reception",
  status:"OPEN",
  followUpStatus:"NOT_REQUIRED",
  guestOutcome:"UNKNOWN",
});

async function bootstrapOwner(page){
  const response=await page.request.post("/api/auth/bootstrap",{data:owner});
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

  const houseEnvelope=await getShared(page,"house");
  const house=houseEnvelope.state;
  await putShared(page,"house",houseEnvelope,{
    ...house,
    guestCases:[...house.guestCases.filter(row=>!["GI-E2E-BEDBUG","GI-E2E-NOISE"].includes(row.id)),guestCase("GI-E2E-BEDBUG","Bed Bugs","high"),guestCase("GI-E2E-NOISE","Noise","low")],
  });
}

test.describe.serial("House OS canonical operating loop",()=>{
  test("browser proves canonical requirements, verification lifecycle, publishing, navigation and history",async({page})=>{
    await bootstrapOwner(page);
    await initializeSharedState(page);
    await installE2EPolicyAndTruth(page);

    // Standard predicate → Requirement → Work.
    let control=await queue(page);
    const matched=control.items.find(item=>item.sourceRef==="GI-E2E-BEDBUG");
    const negative=control.items.find(item=>item.sourceRef==="GI-E2E-NOISE");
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
    await expect(page.getByRole("heading",{name:"House OS understands"})).toBeVisible();

    await page.goto(`/operations/requirements/${encodeURIComponent(matched.requirementId)}`);
    await expect(page.getByText("E2E critical bed bug recovery")).toBeVisible();
    await expect(page.getByText("E2E guest recovery is verified complete.").first()).toBeVisible();
    await expect(page.getByText("Permanent operational history")).toBeVisible();

    // Rejection keeps Requirement alive.
    houseEnvelope=await getShared(page,"house");
    await putShared(page,"house",houseEnvelope,{
      ...houseEnvelope.state,
      tasks:houseEnvelope.state.tasks.map(task=>task.id===requirementTask.id?{...task,status:"REJECTED",verifier:"E2E independent verifier",rejectionReason:"E2E verification failed"}:task),
    });
    control=await queue(page);
    expect(control.items.find(item=>item.requirementId===matched.requirementId)?.status).toBe("REJECTED");

    // Evidence + reverification closes the Requirement without deleting history.
    houseEnvelope=await getShared(page,"house");
    await putShared(page,"house",houseEnvelope,{
      ...houseEnvelope.state,
      tasks:houseEnvelope.state.tasks.map(task=>task.id===requirementTask.id?{...task,status:"VERIFIED",verifier:"E2E independent verifier",rejectionReason:undefined,evidence:[...(task.evidence||[]),"E2E-EVIDENCE-1"]}:task),
    });
    await queue(page);
    const detailResponse=await page.request.get(`/api/requirements/${encodeURIComponent(matched.requirementId)}`);
    expect(detailResponse.ok()).toBeTruthy();
    const detail=await detailResponse.json();
    expect(detail.requirement.status).toBe("VERIFIED");
    expect(detail.requirement.evidenceIds).toContain("E2E-EVIDENCE-1");
    const historyBeforeRollover=detail.events.length;
    expect(historyBeforeRollover).toBeGreaterThanOrEqual(3);

    // 07:00 operating-day rollover changes the day, not the permanent Requirement history.
    houseEnvelope=await getShared(page,"house");
    await putShared(page,"house",houseEnvelope,{...houseEnvelope.state,operatingDate:"2000-01-01"});
    const rollover=await page.request.post("/api/system/operating-day");
    expect(rollover.ok()).toBeTruthy();
    const afterRollover=await (await page.request.get(`/api/requirements/${encodeURIComponent(matched.requirementId)}`)).json();
    expect(afterRollover.requirement.status).toBe("VERIFIED");
    expect(afterRollover.events.length).toBeGreaterThanOrEqual(historyBeforeRollover);

    // Weekly roster publication is scoped to the selected week.
    await page.goto("/tools/schedule");
    await expect(page.getByRole("heading",{name:"Published roster"})).toBeVisible();
    const weekLabel=(await page.locator(".tool-toolbar-left b").textContent())||"";
    const weekStart=weekLabel.slice(0,10);
    await page.getByLabel("Person").selectOption({label:"Jair"});
    await page.getByRole("button",{name:"Add to week"}).click();
    await expect.poll(async()=>{
      const tools=(await getShared(page,"tools")).state;
      return tools.scheduleAssignments.some(row=>row.person==="Jair"&&row.date>=weekStart);
    }).toBe(true);
    await page.getByRole("button",{name:"Publish this week"}).click();
    await expect(page.locator(".tool-toolbar-left .tool-status")).toHaveText("PUBLISHED");
    await expect.poll(async()=>{
      const tools=(await getShared(page,"tools")).state;
      return tools.schedulePublications?.[weekStart]?.status;
    }).toBe("PUBLISHED");
    await page.getByRole("button",{name:"Next →"}).click();
    await expect(page.locator(".tool-toolbar-left .tool-status")).toHaveText("DRAFT");
    expect((await getShared(page,"tools")).state.schedulePublications?.[weekStart]?.status).toBe("PUBLISHED");

    // Canonical Person/access surface resolves the authenticated human.
    await page.goto("/tools/people");
    await expect(page.getByRole("heading",{name:"People"})).toBeVisible();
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
    await page.locator('a[href="/operations/events/EVT-E2E-COMMAND"]').click();
    await expect(page.getByRole("heading",{name:"E2E Event Command"})).toBeVisible();
    await expect(page.getByText("E2E dependency")).toBeVisible();

    // Room navigation remains exact even when live Cloudbeds bed truth is unavailable in CI.
    await page.goto("/operations/rooms/map");
    await expect(page.getByRole("heading",{name:"Clickable House Map"})).toBeVisible();
    const roomLink=page.getByRole("link",{name:/Open Room 23/i});
    await expect(roomLink).toBeVisible();
    await roomLink.click();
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
});
