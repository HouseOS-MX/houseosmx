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
 const person={id:"E2E-SCHEDULE-P1",name:"E2E Scheduler",primaryFunction:"Front Desk",functions:["Front Desk"],phone:"",active:true};
 const assignment={id:"E2E-SCHEDULE-A1",date:"2026-09-21",function:"Front Desk",position:"Reception",person:person.name,personId:person.id,start:"08:00",end:"16:00",location:"Reception",notes:"Roster browser fixture",status:"DRAFT"};
 const nextState={
  ...tools,
  people:[...tools.people.filter(row=>row.id!==person.id),person],
  scheduleAssignments:[...tools.scheduleAssignments.filter(row=>row.id!==assignment.id),assignment],
  schedulePublications:{...(tools.schedulePublications||{}),"2026-09-21":{weekStart:"2026-09-21",status:"DRAFT"}},
 };
 const response=await page.request.put("/api/shared/tools",{data:{expectedRevision:envelope.revision,state:nextState}});
 expect(response.ok()).toBeTruthy();
 await page.goto("/tools/schedule");
 await expect(page.getByRole("heading",{name:"Weekly roster"})).toBeVisible();
 await expect(page.getByText("Who is working where and when?")).toBeVisible();
 await expect(page.getByRole("button",{name:/E2E Scheduler/}).first()).toBeVisible();
 await page.getByRole("button",{name:/E2E Scheduler/}).first().click();
 await expect(page.getByRole("dialog",{name:"Edit assignment"})).toBeVisible();
 await page.getByLabel("Start").fill("09:00");
 await page.getByLabel("End").fill("17:00");
 await page.getByRole("button",{name:"Save assignment"}).click();
 await expect(page.getByText(/Assignment saved/)).toBeVisible();
 await page.reload();
 await expect(page.getByRole("button",{name:/09:00–17:00/}).first()).toBeVisible();
 await page.getByRole("button",{name:"Send week to review"}).click();
 await expect(page.getByText("Week sent to review.")).toBeVisible();
 await page.getByRole("button",{name:"Publish this week"}).click();
 await expect(page.getByText("Week published.")).toBeVisible();
 await page.getByRole("button",{name:/09:00–17:00/}).first().click();
 await page.getByLabel("Location").fill("Front Desk");
 await page.getByRole("button",{name:"Save assignment"}).click();
 await expect(page.locator(".schedule-week-nav .tool-status")).toHaveText("DRAFT");
 await page.reload();
 await expect(page.getByRole("button",{name:/Front Desk/}).first()).toBeVisible();
 for(const size of [{width:1024,height:900},{width:768,height:900},{width:390,height:844}]){await page.setViewportSize(size);await expect(page.locator(".schedule-mobile-days")).toBeVisible();await expect(page.locator(".schedule-timeline")).toBeHidden();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);}
 const finalEnvelope=await shared(page),saved=finalEnvelope.state.scheduleAssignments.find(row=>row.id===assignment.id);
 expect(saved).toMatchObject({start:"09:00",end:"17:00",location:"Front Desk",status:"DRAFT"});
});
