import {test,expect} from "@playwright/test";
import {independentActor} from "./audit-actors.mjs";

const owner={displayName:"E2E Owner",pin:"2468",userCode:"01"};
async function authenticateOwner(page){
 let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});
 if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});
 expect(response.ok(),"E2E Owner bootstrap/login").toBeTruthy();
 const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}
async function getShared(page,scope){const response=await page.request.get(`/api/shared/${scope}`,{headers:{"cache-control":"no-store"}});expect(response.ok()).toBeTruthy();return response.json()}
async function putShared(page,scope,envelope,state){const response=await page.request.put(`/api/shared/${scope}`,{data:{state,expectedRevision:envelope.revision}});expect(response.ok(),await response.text()).toBeTruthy();return response.json()}
async function initialize(page){await page.goto("/operations");await expect.poll(async()=>Boolean((await getShared(page,"tools")).state),{timeout:15_000}).toBe(true)}

test("W3.5 bathroom blocker requires repair plus physical re-verification",async({page})=>{
 await authenticateOwner(page);await initialize(page);
 await page.goto("/operations/housekeeping");
 await page.getByRole("link",{name:"Stayover + bathrooms"}).click();
 await expect(page.getByRole("heading",{name:"Stayover + Bathroom Condition"})).toBeVisible();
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
 const forged=await page.request.put('/api/shared/tools',{data:{expectedRevision:toolsEnvelope.revision,state:{maintenanceTickets:toolsEnvelope.state.maintenanceTickets.map(t=>t.id===ticketId?{...t,status:'VERIFIED',verifiedById:'invented'}:t)}}});
 expect(forged.status()).toBe(403);
 toolsEnvelope=await putShared(page,"tools",toolsEnvelope,{maintenanceTickets:toolsEnvelope.state.maintenanceTickets.map(row=>row.id===ticketId?{...row,status:"DIAGNOSING"}:row)});
 toolsEnvelope=await putShared(page,"tools",toolsEnvelope,{maintenanceTickets:toolsEnvelope.state.maintenanceTickets.map(row=>row.id===ticketId?{...row,status:"SUBMITTED",outcome:"Exposed conductor isolated and repaired; circuit function tested."}:row)});
 expect(toolsEnvelope.state.maintenanceTickets.find(t=>t.id===ticketId).submittedById).toBeTruthy();
 const lead=await independentActor(page,'73','E2E Maintenance Verifier',['TOOLS','MAINTENANCE_VERIFY','MAINTENANCE_VIEW']);
 try{
  const leadEnvelope=await getShared(lead.page,'tools');
  await putShared(lead.page,'tools',leadEnvelope,{maintenanceTickets:leadEnvelope.state.maintenanceTickets.map(row=>row.id===ticketId?{...row,status:'VERIFIED',verification:'Independent test confirms insulated conductor and safe bathroom.'}:row)});
 }finally{await lead.context.close();}

 const verified=await page.request.post("/api/housekeeping/condition",{data:{action:"VERIFY",requirementId:reported.condition.id,note:"Re-inspected after repair: dry, safe and fully functional"}});
 expect(verified.ok(),await verified.text()).toBeTruthy();const body=await verified.json();expect(body.ok).toBe(true);expect(body.requirement.status).toBe("VERIFIED");
 expect(body.requirement.verification.verifiedBy).toBe("E2E Owner");
});
