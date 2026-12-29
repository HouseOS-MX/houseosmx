import {test,expect} from "@playwright/test";
import {createRequire} from "node:module";

const require = createRequire(import.meta.url);
const {mexicoCityClock,saveRecurringSeries} = require("../src/domain/activity-recurrence.ts");

test("recurring Builder groups dates, opens their exact Command and never writes while navigating",async({page})=>{
  if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||!process.env.HOUSEOS_DB_PATH)throw new Error("Local synthetic browser fixture only");
  let login=await page.request.post("/api/auth/bootstrap",{data:{displayName:"E2E Owner",pin:"2468"}});
  if(login.status()===409)login=await page.request.post("/api/auth/login",{data:{userCode:"01",pin:"2468"}});
  expect(login.ok()).toBe(true);
  const token=login.headers()["set-cookie"]?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();
  await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
  await page.goto("/tools/events");
  const read=async()=>{const response=await page.request.get("/api/shared/tools");expect(response.ok()).toBe(true);return response.json();};
  await expect.poll(async()=>Boolean((await read()).state)).toBe(true);
  const before=await read(),clock=mexicoCityClock();
  const standard={id:"E2E-NAV-STD",title:"Synthetic music Standard",area:"Activities",version:3,status:"PUBLISHED",owner:"Activities",intent:"Hosted music",criteria:[],evidence:"Event Command",verifier:"Management",frequency:"Weekly",failureResponse:"Review",changeNote:"Synthetic navigation fixture",activityDefinition:{activityKey:"e2e-navigation-music",title:"Synthetic navigation music",start:"20:00",end:"23:00",location:"Bar",owner:"Activities",intention:"Host one shared music night",guestPromise:"Shared music",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:"Core model",departmentWork:[{id:"host",department:"Activities",task:"Host music",owner:"Activities lead",status:"OPEN"}],successMeasures:[]}};
  const series={id:"E2E-NAV-SERIES",activityKey:"e2e-navigation-music",title:"Synthetic navigation music",frequency:"WEEKLY",weekday:6,startDate:clock.date,active:true,skippedDates:[],activityStandardId:standard.id,activityStandardVersion:3,createdAt:clock.iso,createdBy:"E2E Owner",updatedAt:clock.iso,updatedBy:"E2E Owner"};
  const seeded=saveRecurringSeries({...before.state,standards:[...before.state.standards,standard]},series,clock).state;
  const save=await page.request.put("/api/shared/tools",{data:{expectedRevision:before.revision,state:seeded}});expect(save.ok(),await save.text()).toBe(true);
  const persisted=await read(),dates=persisted.state.calendarEvents.filter(row=>row.recurrenceSeriesId===series.id);
  expect(dates.length).toBe(12);
  // Global Front Desk/housekeeping reconciliation is existing behavior on all pages.
  // Count operational Activity/Standard/occurrence writes, then compare all Tools truth.
  let writes=0;page.on("request",request=>{const path=new URL(request.url()).pathname;if(["PUT","POST","PATCH","DELETE"].includes(request.method())&&(path==="/api/shared/tools"||path.startsWith("/api/events/")))writes++;});
  await page.reload();
  const selector=page.getByRole("combobox",{name:"Event occurrence",exact:true});
  await selector.selectOption("series:"+series.id);
  await expect(page).toHaveURL(/series=E2E-NAV-SERIES/);
  const core=page.getByRole("region",{name:"Recurring Activity",exact:true});
  await expect(core).toContainText("Pinned Activity Standard v3");await expect(core).toContainText("Weekly · Saturday");
  await expect(selector.locator('option[value^="ACT-e2e-nav-series-"]')).toHaveCount(0);
  await expect(selector.locator('option[value="series:E2E-NAV-SERIES"]')).toHaveCount(1);
  await expect(core.locator("details")).not.toHaveAttribute("open","");
  await core.locator("summary").click();
  await expect(core.getByRole("link",{name:"Open Event Command",exact:false})).toHaveCount(12);
  const first=dates[0],command=core.getByRole("link",{name:"Open Event Command · "+first.date,exact:true});
  await expect(command).toHaveAttribute("href","/operations/events/"+first.id);await command.click();
  await expect(page.getByRole("heading",{name:series.title,exact:true})).toBeVisible();
    await page.locator('#event-brief > summary').click();
  await expect(page.getByRole("region",{name:"Event overview"})).toContainText(standard.activityDefinition.intention);
  await expect(page.getByRole("region",{name:"Event Day Sheet"})).toBeVisible();await expect(page.getByRole("region",{name:"Event results"})).toBeVisible();
  await page.goto("/tools/events?series="+series.id);
  await expect(core).toContainText("Pinned Activity Standard v3");
  await core.getByRole("link",{name:"Open pinned Activity Standard v3",exact:true}).click();
  await expect(page.getByLabel("Activity title", {exact:true})).toHaveValue(series.title);
  await expect(page.getByLabel("Activity title", {exact:true})).toBeDisabled();
  await expect(page.getByLabel("Intention",{exact:true})).toHaveValue(standard.activityDefinition.intention);
  await page.getByRole("link",{name:"Return to recurring Activity",exact:true}).click();
  await expect(core).toContainText(series.title);await page.reload();await expect(core).toContainText("Pinned Activity Standard v3");
  expect(writes).toBe(0);expect((await read()).state).toEqual(persisted.state);
});
