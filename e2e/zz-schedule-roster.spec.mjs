import {test,expect} from "@playwright/test";

const owner={userCode:"01",pin:"2468"};
async function login(page){let response=await page.request.post("/api/auth/login",{data:owner});if(!response.ok())response=await page.request.post("/api/auth/bootstrap",{data:{displayName:"E2E Owner",pin:owner.pin}});expect(response.ok()).toBeTruthy();const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);}
async function shared(page){const response=await page.request.get("/api/shared/tools");expect(response.ok()).toBeTruthy();return response.json();}

test("weekly roster is primary, persists edits, publishes by week, and has a mobile fallback",async({page})=>{
 await page.setViewportSize({width:1440,height:1000});
 await login(page);
 await page.goto("/tools/schedule");
 await expect(page.getByRole("heading",{name:"Weekly roster"})).toBeVisible();
 await expect.poll(async()=>Boolean((await shared(page)).state)).toBe(true);
 const envelope=await shared(page),tools=envelope.state;
 const person={id:"E2E-SCHEDULE-P1",name:"E2E Scheduler",primaryFunction:"Front Desk",functions:["Front Desk","Bar"],phone:"",active:true};
 const coveragePeople=tools.people.filter(row=>row.active&&row.functions.includes("Front Desk")).slice(0,7);
 expect(coveragePeople).toHaveLength(7);
 const assignment={id:"E2E-SCHEDULE-A1",date:"2026-09-21",function:"Front Desk",position:"Reception",person:person.name,personId:person.id,start:"08:00",end:"16:00",location:"Reception",notes:"Roster browser fixture",status:"DRAFT"};
 const barAssignment={...assignment,id:"E2E-SCHEDULE-A2",date:"2026-09-23",function:"Bar",position:"Bartender",start:"21:00",end:"02:00",location:"Bar"};
 const coverageAssignments=coveragePeople.flatMap((worker,day)=>[{...assignment,id:`E2E-COVERAGE-AM-${day}`,date:`2026-09-${21+day}`,person:worker.name,personId:worker.id,start:"07:00",end:"14:00"},{...assignment,id:`E2E-COVERAGE-PM-${day}`,date:`2026-09-${21+day}`,person:worker.name,personId:worker.id,start:"14:00",end:"21:00"}]);
 const nextState={
  ...tools,
  people:[...tools.people.filter(row=>row.id!==person.id),person],
  scheduleAssignments:[...tools.scheduleAssignments.filter(row=>row.date<"2026-09-21"||row.date>"2026-09-27"),assignment,barAssignment,...coverageAssignments],
  schedulePublications:{...(tools.schedulePublications||{}),"2026-09-21":{weekStart:"2026-09-21",status:"DRAFT"}},
 };
 const response=await page.request.put("/api/shared/tools",{data:{expectedRevision:envelope.revision,state:nextState}});
 expect(response.ok()).toBeTruthy();
 await page.goto("/tools/schedule");
 await expect(page.getByRole("heading",{name:"Weekly roster"})).toBeVisible();
 await expect(page.getByText("All House · By Person")).toBeVisible();
 await expect(page.getByText("FD Volunteer · Midday")).toBeVisible();
 await expect(page.getByRole("tab",{name:/Front Desk/})).toBeVisible();
 await expect(page.getByRole("tab",{name:/Bar/})).toBeVisible();
 await expect(page.getByRole("tab",{name:/Housekeeping 0/})).toBeVisible();
 await expect(page.getByRole("tab",{name:/Management/})).toHaveCount(0);
 await expect(page.getByRole("tab",{name:/Activities/})).toHaveCount(0);
 await expect(page.getByRole("tab")).toHaveCount(4);
 const frontDeskBar=page.locator('.schedule-tape-shift[aria-label^="E2E Scheduler Front Desk"]');
 await expect(frontDeskBar).toBeVisible();
 await expect(page.locator('.schedule-tape-shift[aria-label^="E2E Scheduler Bar"]')).toBeVisible();
 await expect(page.locator('.schedule-tape-shift[aria-label^="E2E Scheduler Bar"]')).toContainText("+1 day");
 await expect(page.getByLabel("Resize start for E2E Scheduler").first()).toBeVisible();
 await expect(page.getByLabel("Resize end for E2E Scheduler").first()).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
 const frontDeskTrack=frontDeskBar.locator("xpath=..");
 const trackBox=await frontDeskTrack.boundingBox();
 expect(trackBox).toBeTruthy();
 const resizeTransfer=await page.evaluateHandle(()=>new DataTransfer());
 const resizeEnd=frontDeskBar.locator(".schedule-resize-handle.end");
 const resizePoint={clientX:trackBox.x+trackBox.width*(17/(7*24)),clientY:trackBox.y+30,dataTransfer:resizeTransfer};
 await resizeEnd.dispatchEvent("dragstart",{dataTransfer:resizeTransfer});
 await frontDeskTrack.dispatchEvent("dragover",resizePoint);
 await frontDeskTrack.dispatchEvent("drop",resizePoint);
 await expect(page.getByText(/Resized E2E Scheduler/)).toBeVisible();
 const resizedBar=page.locator('.schedule-tape-shift[aria-label*="08:00 to 17:00"]');
 await expect(resizedBar).toBeVisible();
 const moveTransfer=await page.evaluateHandle(()=>new DataTransfer());
 const movePoint={clientX:trackBox.x+trackBox.width*((24+9)/(7*24)),clientY:trackBox.y+30,dataTransfer:moveTransfer};
 await resizedBar.dispatchEvent("dragstart",{dataTransfer:moveTransfer});
 await frontDeskTrack.dispatchEvent("dragover",movePoint);
 await frontDeskTrack.dispatchEvent("drop",movePoint);
 await expect(page.getByText(/Moved E2E Scheduler/)).toBeVisible();
 await expect.poll(async()=>{const current=await shared(page);return current.state.scheduleAssignments.find(row=>row.id===assignment.id)?.date}).toBe("2026-09-22");
 await page.getByRole("tab",{name:/Bar/}).click();
 await expect(page.getByText("Bar · By Person")).toBeVisible();
 await expect(page.locator('.schedule-tape-shift[aria-label^="E2E Scheduler Bar"]')).toBeVisible();
 await expect(page.locator('.schedule-tape-shift[aria-label^="E2E Scheduler Front Desk"]')).toHaveCount(0);
 await page.getByRole("tab",{name:/All House/}).click();
 await page.getByRole("button",{name:"By Day"}).click();
 await expect(page.getByText("All House · By Day")).toBeVisible();
 await expect(page.locator(".schedule-by-day").getByText("E2E Scheduler").first()).toBeVisible();
 await page.getByRole("button",{name:"By Person"}).click();
 await page.getByRole("button",{name:/E2E Scheduler/}).first().click();
 const editor=page.getByRole("dialog",{name:"Edit assignment"});
 await expect(editor).toBeVisible();
 await editor.getByLabel("Start",{exact:true}).fill("09:00");
 await editor.getByLabel("End",{exact:true}).fill("17:00");
 await page.getByRole("button",{name:"Save assignment"}).click();
 await expect(page.getByText(/Assignment saved/)).toBeVisible();
 await page.reload();
 await expect(page.locator('.schedule-tape-shift[aria-label*="09:00 to 17:00"]')).toBeVisible();
 await page.getByRole("button",{name:"Send week to review"}).click();
 await expect(page.getByText("Week sent to review.")).toBeVisible();
 await page.getByLabel(/Acknowledge .* warnings/).check();
 await page.getByRole("button",{name:"Publish this week"}).click();
 await expect(page.getByText(/Week published/)).toBeVisible();
 await page.locator('.schedule-tape-shift[aria-label*="09:00 to 17:00"]').click();
 await page.getByRole("dialog",{name:"Edit assignment"}).getByLabel("Location",{exact:true}).fill("Front Desk");
 await page.getByRole("button",{name:"Save assignment"}).click();
 await expect(page.locator(".schedule-week-nav .tool-status")).toHaveText("DRAFT");
 await page.reload();
 await expect(page.getByRole("button",{name:/Front Desk/}).first()).toBeVisible();
 for(const size of [{width:1024,height:900},{width:768,height:900},{width:390,height:844}]){await page.setViewportSize(size);await expect(page.locator(".schedule-mobile-days")).toBeVisible();await expect(page.locator(".schedule-tape-scroll")).toBeHidden();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);}
 const finalEnvelope=await shared(page),saved=finalEnvelope.state.scheduleAssignments.find(row=>row.id===assignment.id);
 expect(saved).toMatchObject({date:"2026-09-22",start:"09:00",end:"17:00",location:"Front Desk",status:"DRAFT"});
});
