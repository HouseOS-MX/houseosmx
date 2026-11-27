import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",pin:"2468",userCode:"01"};
async function authenticateOwner(page){
 let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});
 if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});
 expect(response.ok(),"E2E Owner bootstrap/login").toBeTruthy();
 const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}
async function getShared(page,scope){const response=await page.request.get(`/api/shared/${scope}`,{headers:{"cache-control":"no-store"}});expect(response.ok(),await response.text()).toBeTruthy();return response.json()}
async function putShared(page,scope,envelope,state){const response=await page.request.put(`/api/shared/${scope}`,{data:{state,expectedRevision:envelope.revision}});expect(response.ok()).toBeTruthy();return response.json()}
async function initialize(page){await page.goto("/operations");await expect.poll(async()=>Boolean((await getShared(page,"tools")).state),{timeout:15_000}).toBe(true)}

test("W3.5 bathroom blocker requires repair plus physical re-verification",async({page})=>{
 await authenticateOwner(page);await initialize(page);
 // Independent Maintenance verification now requires an explicit Person binding,
 // not a display-name match. Establish it normally in disposable storage.
 const session=await (await page.request.get('/api/auth/status')).json();
 const directory=await (await page.request.get('/api/people')).json();
 if(!directory.people.some(person=>person.operational&&person.auth?.userId===session.user.id)){
  const created=await page.request.post('/api/people',{data:{action:'CREATE',person:{name:'Synthetic independent Owner verifier',primaryFunction:'Management',functions:['Management'],active:true}}});
  expect(created.ok(),await created.text()).toBe(true);const person=(await created.json()).person;
  const bound=await page.request.post('/api/people',{data:{personId:person.id,userId:session.user.id}});expect(bound.ok(),await bound.text()).toBe(true);
 }
 // This scenario verifies the condition-control workflow, not the navigation
 // link. Navigate directly so a hydration-time shell replacement cannot detach
 // the link between Playwright's actionability check and click dispatch.
 await page.goto("/operations/housekeeping/conditions");
 await expect(page.getByRole("heading",{name:"Stayover + Bathroom Condition"})).toBeVisible();
 await expect(page.getByText("Due 15:00 · independent verification")).toBeVisible();
 await expect(page.getByTestId("w35-source-state")).toBeVisible();

 const observationId=`E2E-W35-${Date.now()}`;
 const report=await page.request.post("/api/housekeeping/condition",{data:{action:"REPORT_FAILURE",observationId,location:"E2E shared bathroom",problemClass:"ELECTRICAL_SAFETY",detail:"Exposed electrical conductor beside the sink"}});
 expect(report.ok()).toBeTruthy();const reported=await report.json();expect(reported.ok).toBe(true);expect(reported.impact).toBe("BLOCKING_MAINTENANCE");
 expect(reported.condition.relatedRequirementIds).toContain(reported.maintenanceRequirement.id);
 expect(reported.maintenanceRequirement.relatedRequirementIds).toContain(reported.condition.id);

 const premature=await page.request.post("/api/housekeeping/condition",{data:{action:"VERIFY",requirementId:reported.condition.id,note:"Physical inspection says bathroom now acceptable"}});
 expect(premature.status()).toBe(409);

 let toolsEnvelope=await getShared(page,"tools");
 const ticketId=reported.ticket.id;
 expect(toolsEnvelope.state.maintenanceTickets.some(row=>row.id===ticketId)).toBe(true);
 // Use the guarded lifecycle, never manufacture VERIFIED in fixture setup.
 const workerId=`SYNTHETIC-MAINTAINER-${Date.now()}`;
 toolsEnvelope=await putShared(page,"tools",toolsEnvelope,{...toolsEnvelope.state,people:[...toolsEnvelope.state.people,{id:workerId,name:"Synthetic independent maintainer",active:true,primaryFunction:"Maintenance",functions:["Maintenance"],capabilities:["Maintenance"]}],maintenanceTickets:toolsEnvelope.state.maintenanceTickets.map(row=>row.id===ticketId?{...row,status:"ASSIGNED",assignedPersonId:workerId,assignedPersonName:"Synthetic independent maintainer",requiredOutcome:"Synthetic electrical repair verified",assignmentDue:"Today"}:row)});
 toolsEnvelope=await putShared(page,"tools",toolsEnvelope,{...toolsEnvelope.state,maintenanceTickets:toolsEnvelope.state.maintenanceTickets.map(row=>row.id===ticketId?{...row,status:"SUBMITTED",evidence:["SYNTHETIC E2E repair evidence"]}:row)});
 toolsEnvelope=await putShared(page,"tools",toolsEnvelope,{...toolsEnvelope.state,maintenanceTickets:toolsEnvelope.state.maintenanceTickets.map(row=>row.id===ticketId?{...row,status:"VERIFIED",verification:"Independent synthetic repair verification"}:row)});

 const verified=await page.request.post("/api/housekeeping/condition",{data:{action:"VERIFY",requirementId:reported.condition.id,note:"Re-inspected after repair: dry, safe and fully functional"}});
 expect(verified.ok()).toBeTruthy();const body=await verified.json();expect(body.ok).toBe(true);expect(body.requirement.status).toBe("VERIFIED");
 expect(body.requirement.verification.verifiedBy).toBe("E2E Owner");
});
