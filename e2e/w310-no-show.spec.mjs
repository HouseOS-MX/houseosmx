import {test,expect} from "./test-fixture.mjs";

const owner={displayName:"E2E Owner",pin:"2468",userCode:"01"};
async function authenticateOwner(page){
 let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});
 if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});
 expect(response.ok(),"E2E Owner bootstrap/login").toBeTruthy();
 const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
 await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}
async function getShared(page,scope){const response=await page.request.get(`/api/shared/${scope}`,{headers:{"cache-control":"no-store"}});expect(response.ok()).toBeTruthy();return response.json()}
async function initialize(page){await page.goto("/operations");await expect.poll(async()=>Boolean((await getShared(page,"tools")).state),{timeout:15_000}).toBe(true)}

test("W3.10 no-show requires structured consequences before functional-lead verification",async({page})=>{
 await authenticateOwner(page);await initialize(page);
 const reservationID=`E2E-NS-${Date.now()}`;
 const seeded=await page.request.post("/api/system/e2e/no-show",{data:{reservationID,guestName:"No Show E2E",operatingDate:"2026-09-05",checkIn:"2026-09-04",checkOut:"2026-09-06",status:"no_show"}});
 expect(seeded.ok(),"isolated canonical no-show source fixture").toBeTruthy();const fixture=await seeded.json();expect(fixture.ok).toBe(true);expect(fixture.caseRecord.noShow.path).toBe("MULTI_NIGHT");

 await page.goto("/app");
 const caseTitle=page.getByText("No Show E2E · No-show").last();await expect(caseTitle).toBeVisible();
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
