import {mkdirSync} from "node:fs";
import {resolve} from "node:path";
import {test,expect} from "@playwright/test";

const owner={displayName:"E2E Owner",userCode:"01",pin:"2468"};
const output=resolve("artifacts/overview-bounded-composition");

async function bootstrapOwner(page){
  let response=await page.request.post("/api/auth/bootstrap",{data:{displayName:owner.displayName,pin:owner.pin}});
  if(response.status()===409)response=await page.request.post("/api/auth/login",{data:{userCode:owner.userCode,pin:owner.pin}});
  expect(response.ok(),"local owner bootstrap/login").toBeTruthy();
  const token=(response.headers()["set-cookie"]||"").match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];
  expect(token,"bootstrap session token").toBeTruthy();
  await page.context().addCookies([{name:"houseos_session",value:token,url:"http://127.0.0.1:3000",httpOnly:true,sameSite:"Lax"}]);
}

const period=(key,label,amount,pace,state="LIVE")=>({
  key,label,amount,currency:"MXN",state,
  source:key==="TODAY"?"Canonical Parrot reporting":"Canonical Cloudbeds DFR roomRevenue",
  basis:key==="TODAY"?"Approved live Bar pace":"Completed service days versus prior-year equivalent dates",
  coverage:{available:11,required:11,label:"11/11"},
  pace:{state:pace,percent:pace==="WATCH"?95:pace==="AT_RISK"?72:108,expected:key==="TODAY"?17000:326386,variance:key==="TODAY"?-15800:-16319,label:"Canonical evaluator result"},
  comparison:{value:326386,label:"Comparable period"},
  series:[{date:"2026-09-10",value:28750,state:"COMPLETE"},{date:"2026-09-11",value:30125,state:"COMPLETE"}],
});

const financial={
  ok:true,property:{id:"8335835769864192",name:"Apapacho"},asOf:"2026-09-15T18:00:00.000Z",
  bed:{available:true,periods:[period("MONTH","This month",310067,"WATCH","COMPLETE")]},
  bar:{available:true,periods:[period("TODAY","Today",1200,"AT_RISK")]},
  weeklyRevenuePerformance:{
    state:"WATCH",reason:"Bed is WATCH; Bar is ON PACE.",
    week:{monday:"2026-09-14",sunday:"2026-09-20",completedThrough:"2026-09-14",completedDays:1},
    bed:{state:"WATCH",percent:95,currentRevenue:28000,comparisonRevenue:29474,currentDates:["2026-09-14"],comparisonDates:["2025-09-15"],source:"Cloudbeds DFR roomRevenue",basis:"Equivalent completed weekday",reason:"Complete canonical comparison coverage."},
    bar:{state:"ON_PACE",percent:108,currentRevenue:18360,comparisonRevenue:17000,currentDates:["2026-09-14"],comparisonDates:["2026-09-07"],source:"Parrot",basis:"Equivalent completed weekday",reason:"Complete canonical comparison coverage."},
    provisional:{date:"2026-09-15",bedRevenue:19118.65,bedState:"LIVE",barRevenue:1200,barState:"LIVE"},
  },
  discountReview:null,
};

test("Overview composition remains bounded and readable from 1920px to 390px",async({page})=>{
  mkdirSync(output,{recursive:true});
  await bootstrapOwner(page);
  await page.goto("/operations");
  await expect.poll(async()=>Boolean((await (await page.request.get("/api/shared/tools")).json()).state),{timeout:15_000}).toBe(true);
  const toolsResponse=await page.request.get("/api/shared/tools"),tools=await toolsResponse.json();
  const maintenance={id:"MT-E2E-OVERVIEW",title:"Repair rooftop water line pressure",area:"Rooftop",problemClass:"Plumbing",severity:"URGENT",owner:"Maintenance",status:"DIAGNOSING",reportedAt:"Synthetic local visual acceptance",due:"Same day",detail:"Local-only fixture used to verify compact Management Attention composition.",evidence:[]};
  const visualTools={...tools,state:{...tools.state,maintenanceTickets:[maintenance,...tools.state.maintenanceTickets.filter(row=>row.id!==maintenance.id)]}};
  await page.route("**/api/shared/tools",route=>route.request().method()==="GET"?route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(visualTools)}):route.continue());

  let financialRequests=0,attentionRequests=0;
  await page.route("**/api/operations/overview-financial-pulse",route=>{financialRequests++;return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(financial)});});
  await page.route("**/api/operations/management-alerts?scope=secondary",route=>{attentionRequests++;return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,asOf:financial.asOf,alerts:[],conditions:[],policy:{persisted:false,acknowledgement:false,occupancyAlert:false}})});});
  await page.route("https://api.open-meteo.com/**",route=>route.abort());

  const widths=[1920,1600,1440,1024,768,390];
  for(const width of widths){
    await page.setViewportSize({width,height:1000});
    await page.goto("/operations/overview");
    await expect(page.getByText("MX$310,067",{exact:true}).first()).toBeVisible();
    await expect(page.getByText("MX$1,200",{exact:true}).first()).toBeVisible();
    await expect(page.getByText("Weekly Revenue Performance",{exact:true}).first()).toBeVisible();
    await expect(page.getByText("Repair rooftop water line pressure",{exact:true})).toBeVisible();
    const geometry=await page.evaluate(()=>{
      const root=document.querySelector(".overview311"),bed=document.querySelector('[data-overview-hero-pulse="bed"]'),bar=document.querySelector('[data-overview-hero-pulse="bar"]'),weekly=document.querySelector('[data-overview-hero-pulse="weekly"]');
      const amounts=[bed,bar].map(card=>{const nodes=[...card.querySelectorAll("b")];const node=nodes.find(item=>item.textContent?.includes("MX$"));return node?{client:node.clientWidth,scroll:node.scrollWidth,text:node.textContent}:null;});
      return{bodyClient:document.documentElement.clientWidth,bodyScroll:document.documentElement.scrollWidth,rootWidth:root?.getBoundingClientRect().width??0,cards:[bed,bar,weekly].map(card=>card?.getBoundingClientRect().width??0),amounts};
    });
    expect(geometry.bodyScroll,`${width}px page overflow`).toBeLessThanOrEqual(geometry.bodyClient+1);
    expect(geometry.rootWidth,`${width}px bounded content`).toBeLessThanOrEqual(1321);
    for(const amount of geometry.amounts){expect(amount,`${width}px amount exists`).toBeTruthy();expect(amount.scroll,`${width}px ${amount.text} is not clipped`).toBeLessThanOrEqual(amount.client+1);}
    if(width>=1181){expect(Math.max(...geometry.cards)-Math.min(...geometry.cards),`${width}px balanced financial cards`).toBeLessThan(2);}
    if(width<=390){expect(geometry.cards.every(card=>card>300),"mobile cards stack instead of compressing").toBe(true);}
    await page.screenshot({path:resolve(output,`overview-${width}.png`),fullPage:true});
  }
  expect(financialRequests,"one financial request per explicit refresh").toBe(widths.length);
  expect(attentionRequests,"one secondary-alert request per explicit refresh").toBe(widths.length);
});
