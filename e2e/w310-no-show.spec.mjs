import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",pin:"2468",userCode:"01"};
async function authenticateOwner(page){
 let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});
 if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});
 expect(response.ok(),"E2E Owner bootstrap/login").toBeTruthy();
 const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}
async function getShared(page,scope){const response=await page.request.get(`/api/shared/${scope}`,{headers:{"cache-control":"no-store"}});expect(response.ok()).toBeTruthy();return response.json()}
async function putShared(page,scope,envelope,state){const response=await page.request.put(`/api/shared/${scope}`,{data:{state,expectedRevision:envelope.revision}});expect(response.ok()).toBeTruthy();return response.json()}
async function initialize(page){await page.goto("/operations");await expect.poll(async()=>Boolean((await getShared(page,"tools")).state),{timeout:15_000}).toBe(true)}

test("W3.10 no-show requires structured consequences before functional-lead verification",async({page})=>{
 await authenticateOwner(page);await initialize(page);
 const caseId=`FD-AUTO-NOSHOW-E2E-${Date.now()}`;let house=await getShared(page,"house");
 const caseRecord={id:caseId,time:new Date().toISOString(),guest:"No Show E2E",category:"No-show",severity:"medium",detail:"Cloudbeds explicitly reports this reservation as no-show · two nights. Governed resolution required.",guestOwner:"Reception",opsOwner:"Reception",status:"OPEN",containment:false,reservationID:"E2E-NS-1",followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",noShow:{reservationID:"E2E-NS-1",guestName:"No Show E2E",detectionKind:"EXPLICIT_NO_SHOW",path:"MULTI_NIGHT",nights:2,checkIn:"2026-09-04",checkOut:"2026-09-06",sourceStatus:"no_show",operatingDate:"2026-09-05",observedAt:new Date().toISOString(),detectedAt:new Date().toISOString(),lastObservedAt:new Date().toISOString(),contactOutcome:"NOT_RECORDED",paymentOutcome:"NOT_RECORDED",inventoryOutcome:"NOT_RECORDED",reservationOutcome:"NOT_RECORDED"}};
 house=await putShared(page,"house",house,{...house.state,guestCases:[caseRecord,...(house.state.guestCases||[]).filter(row=>row.id!==caseId)]});

 await page.goto("/app");
 const caseTitle=page.getByText("No Show E2E · No-show");await expect(caseTitle).toBeVisible();
 const caseRow=caseTitle.locator("..").locator("..");await caseRow.getByRole("button",{name:"Resolve no-show"}).click();
 const dialog=page.getByRole("dialog",{name:"Resolve no-show"});await expect(dialog).toBeVisible();
 await expect(dialog.getByText("MULTI NIGHT",{exact:true})).toBeVisible();
 await dialog.getByLabel("Guest contact outcome").selectOption("ATTEMPTED_NO_RESPONSE");
 await dialog.getByLabel("Contact evidence / note").fill("Email and WhatsApp attempted; no response");
 await dialog.getByLabel("Payment outcome").selectOption("NO_CHARGE");
 await dialog.getByLabel("Payment / authorization note").fill("No charge action taken by House OS");
 await dialog.getByLabel("Inventory consequence").selectOption("HELD");
 await dialog.getByLabel("Inventory note").fill("Inventory held pending the recorded reservation outcome");
 await dialog.getByLabel("Truthful reservation outcome").selectOption("NO_SHOW_CONFIRMED");
 await dialog.getByLabel("Final resolution note").fill("No-show confirmed. Contact, payment and inventory consequences are explicit and no automatic PMS mutation was performed.");
 const responsePromise=page.waitForResponse(response=>response.url().includes("/api/front-desk/no-show")&&response.request().method()==="POST");
 await dialog.getByRole("button",{name:"Submit no-show resolution"}).click();
 const response=await responsePromise;expect(response.ok()).toBeTruthy();const body=await response.json();expect(body.ok).toBe(true);
 expect(body.caseRecord.status).toBe("RESOLVED");expect(body.caseRecord.guestOutcome).toBe("UNKNOWN");expect(body.caseRecord.noShow.paymentOutcome).toBe("NO_CHARGE");
 expect(body.requirements.some(row=>row.policy?.standardId==="std-frontdesk-noshow"&&row.status==="WAITING_VERIFICATION")).toBe(true);
 await expect(page.getByText(/no-show resolution submitted for functional-lead verification/i)).toBeVisible();
});
