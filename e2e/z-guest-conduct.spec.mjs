import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",userCode:"01",pin:"2468"};
const propertyId="8335835769864192";
const tokenFrom=response=>(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
async function authenticateOwner(page){let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});expect(response.ok()).toBeTruthy();await page.context().addCookies([{name:"houseos_session",value:tokenFrom(response),url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);}
const today={ok:true,source:"SYNTHETIC_PREVIEW",property:{id:propertyId,name:"SYNTHETIC CI"},date:"2026-09-15",asOf:"2026-09-15T18:00:00.000Z",arrivals:[],departures:[],inHouse:[{reservationID:"E2E-CONDUCT-R1",guestName:"E2E Conduct Guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"unit-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"unit-24-1",roomName:"24 - bed 1"}],status:"checked_in",checkIn:"2026-09-14",checkOut:"2026-09-16",estimatedArrivalTime:null}],rooms:[],housekeeping:[],counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:121,bookedUnits:1,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0.82,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0}};

test("Guest Conduct is offense-first, retained through refresh, and visible to management without duplicate alert truth",async({page,browser})=>{
 await authenticateOwner(page);
 await page.route("**/api/integrations/cloudbeds/today",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(today)}));
 await page.route("**/api/integrations/cloudbeds/reservation-context**",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,reservationID:"E2E-CONDUCT-R1",source:"CLOUDBEDS_RESERVATION",guestRequirements:[],customFields:[],notes:[],fetchedAt:"2026-09-15T18:00:00.000Z"})}));
 await page.goto("/operations/guest-care");
 await page.getByRole("button",{name:"+ Guest complaint / request"}).click();
 await page.getByLabel("1 · Room").selectOption("room-24");
 await page.getByLabel("2 · Active reservation / guest").selectOption("E2E-CONDUCT-R1");
 await page.getByLabel("3 · Guest issue type").selectOption("Guest Conduct & Safety");
 await page.getByLabel("4 · What happened?").selectOption("REFUSAL_OF_STAFF_INSTRUCTIONS");
 await expect(page.getByText("POLICY LEVEL 2",{exact:true})).toBeVisible();
 await expect(page.getByText("Severity",{exact:true})).toHaveCount(0);
 await page.getByLabel("Observable context qualifier (optional)").fill("Repeated instruction was heard and refused.");
 await page.getByLabel("Observable facts").fill("Guest refused the quiet-hours instruction in Room 24.");
 await page.getByRole("button",{name:"Log guest case"}).click();
 await expect(page.getByText("E2E Conduct Guest · Guest Conduct & Safety",{exact:true})).toBeVisible();
 await expect(page.getByText(/POLICY LEVEL 2 · Refusal of staff instructions/)).toBeVisible();
 await page.reload();
 await expect(page.getByText("E2E Conduct Guest · Guest Conduct & Safety",{exact:true})).toBeVisible();

 const inventory=await page.request.get("/api/auth/users"),userCode=(await inventory.json()).nextUserCode;expect(inventory.ok()).toBeTruthy();
 const created=await page.request.post("/api/auth/users",{data:{displayName:"E2E Conduct Lead",userCode,pin:"7755",role:"Front Desk Lead",permissions:["HOUSE_OVERVIEW_VIEW","GUEST_CASE_VIEW","GUEST_CONDUCT_REPORT","GUEST_CONDUCT_EVIDENCE_ADD","GUEST_CONDUCT_LEVEL1_ACTION","GUEST_CONDUCT_FINAL_WARNING","SYSTEM_AUDIT_VIEW"],properties:[propertyId]}});expect(created.ok()).toBeTruthy();
 const managerContext=await browser.newContext(),managerPage=await managerContext.newPage();
 const login=await managerPage.request.post("/api/auth/login",{data:{userCode,pin:"7755"}});expect(login.ok()).toBeTruthy();await managerContext.addCookies([{name:"houseos_session",value:tokenFrom(login),url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
 await managerPage.goto("/operations/guest-care");
 await expect(managerPage.getByText("E2E Conduct Guest · Guest Conduct & Safety",{exact:true})).toBeVisible();
 const alerts=await managerPage.request.get("/api/operations/management-alerts",{headers:{"cache-control":"no-store"}});expect(alerts.ok()).toBeTruthy();const alertBody=await alerts.json();expect(alertBody.alerts.filter(row=>row.source==="GUEST_CONDUCT")).toHaveLength(1);expect(alertBody.alerts.some(row=>row.source==="REQUIREMENT"&&row.fact.includes("E2E Conduct Guest"))).toBe(false);
 await managerContext.close();
});
