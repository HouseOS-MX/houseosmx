import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",pin:"2468",userCode:"01"};
async function authenticateOwner(page){let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});expect(response.ok(),"E2E Owner bootstrap/login").toBeTruthy();const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);}
async function fixture(page,action,seed){const response=await page.request.post("/api/system/e2e/capacity",{data:{action,seed}});expect(response.ok(),`capacity fixture ${action}: ${await response.text()}`).toBeTruthy();const body=await response.json();expect(body.ok).toBe(true);return body;}
async function reset(page){await fixture(page,"RESET",`reset-${Date.now()}`)}
async function expectNoCapacityAlerts(page){
 await page.goto("/operations/capacity");
 await expect(page).toHaveURL(/\/app\/?$/);await expect(page.getByRole('heading',{name:'Front Desk',exact:true}).first()).toBeVisible();await expect(page.getByText("Physical capacity",{exact:true})).toHaveCount(0);
 for(const label of ["Confirmed conflict signals","Verified capacity history","Retained outcomes awaiting proof"]){
  await expect(page.getByText(label,{exact:false})).toHaveCount(0);
 }
 await expect(page.locator('[data-testid="capacity-control"]')).toHaveCount(0);
}

test("current and past capacity alerts stay out of staff lists after refresh; saved source and staff controls are preserved",async({page})=>{
 await authenticateOwner(page);await reset(page);
 const seed=`retained-${Date.now()}`,fixtureRow=await fixture(page,"SEED_CONFLICT",seed);
 expect(fixtureRow.signal.excessUnits).toBe(1);
 await expectNoCapacityAlerts(page);await page.reload();
 await expect(page).toHaveURL(/\/app\/?$/);await expect(page.getByRole('heading',{name:'Front Desk',exact:true}).first()).toBeVisible();await expect(page.getByText("Physical capacity",{exact:true})).toHaveCount(0);
 await expect(page.locator('[data-testid="capacity-control"]')).toHaveCount(0);
 const data=await (await page.request.get("/api/operations/capacity")).json();
 expect(data.snapshot.signals.some(row=>row.id===fixtureRow.signal.id)).toBe(true);
 expect(data.controls).toEqual([]);
 const submit=await page.request.post("/api/operations/capacity",{data:{action:"SUBMIT_RESOLUTION",controlId:fixtureRow.control.id,items:[{reservationID:`${seed}-A`,units:1,outcome:"REASSIGNED_WITHIN_PROPERTY",note:"Synthetic staff reassignment confirmed"}]}});
 expect(submit.ok()).toBe(true);expect((await submit.json()).record.status).toBe("WAITING_VERIFICATION");
 await fixture(page,"CLEAR_SOURCE",seed);
 const rejected=await page.request.post("/api/operations/capacity",{data:{action:"VERIFY",controlId:fixtureRow.control.id}});
 expect(rejected.status()).toBe(409);expect((await rejected.json()).error).toMatch(/independent verification/i);
 await expectNoCapacityAlerts(page);
});

test("a separately recorded staff verification survives without returning its alert to a staff queue",async({page})=>{
 await authenticateOwner(page);await reset(page);
 const saved=await fixture(page,"SEED_WAITING_OTHER_SUBMITTER",`other-${Date.now()}`);
 const verify=await page.request.post("/api/operations/capacity",{data:{action:"VERIFY",controlId:saved.control.id}});
 expect(verify.ok()).toBe(true);const result=await verify.json();expect(result.record.status).toBe("VERIFIED");expect(result.record.verifiedBy).toBe(owner.displayName);
 await expectNoCapacityAlerts(page);
});
