import {test,expect} from "@playwright/test";
import {overviewFixture} from './overview-fixture.mjs';
import {readFileSync} from "node:fs";

// Current HouseConditionCard structure, using its actual styles. The old
// reasonGrid/revenue-span combination is no longer rendered by the application.
const overview=readFileSync(new URL("../src/app/operations/overview/overview.module.css",import.meta.url),"utf8");
const financial=readFileSync(new URL("../src/components/OverviewFinancialPulses.module.css",import.meta.url),"utf8");
const condition=readFileSync(new URL("../src/components/OverviewOperationalSurface.module.css",import.meta.url),"utf8").replace(/:global\(([^)]+)\)/g,'$1');
test("Overview attention leaves no reserved empty cell and preserves narrow reflow",async({page})=>{
  for(const width of [1920,1440,1024,768,390]){
    await page.setViewportSize({width,height:900});
    for(const count of [0,1,2]){
      await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;padding:24px;--mono:monospace;--dark2:#20201d;--white:#fff}${overview}${financial}${condition}</style><section class="houseState conditionCard"><div class="controlFirst"><ul class="conditionMeanings">${Array.from({length:count},(_,i)=>`<li><b>NEEDS ATTENTION</b><span>Operational signal ${i+1}</span></li>`).join("")}</ul></div><div class="heroPulses"><article class="heroPulse"><div class="heroRing">95%</div><div class="heroCopy"><span>Bed Revenue Pulse</span><b>MX$348,031</b><small>95% OF LY PACE · WATCH</small></div></article><article class="heroPulse"><div class="heroRing">254%</div><div class="heroCopy"><span>Bar Revenue Pulse</span><b>MX$33,995</b><small>LIVE · ON PACE</small></div></article></div><div class="supportingDetails" data-house-condition-footer><a class="reasonCell"><span>Requirements</span><b>${count} at risk · 0 verification required</b></a><a class="reasonCell"><span>Data health</span><b>INCOMPLETE</b></a></div></section>`);
      const bounds=await page.locator(".supportingDetails").evaluate(el=>{
        const last=el.lastElementChild.getBoundingClientRect(),box=el.getBoundingClientRect();
        return {gap:box.right-last.right,overflow:document.documentElement.scrollWidth>innerWidth};
      });
      expect(bounds.overflow,`${width}px / ${count} signals overflow`).toBe(false);
      expect(bounds.gap,`${width}px / ${count} signals unused right column`).toBeLessThanOrEqual(2);
      const revenueGap=await page.locator('.heroPulses').evaluate(el=>el.getBoundingClientRect().right-el.lastElementChild.getBoundingClientRect().right);
      expect(revenueGap,`${width}px / ${count} signals unused revenue column`).toBeLessThanOrEqual(2);
      for(const amount of await page.locator(".heroCopy>b").all()){
        expect(await amount.evaluate(el=>el.scrollWidth<=el.clientWidth),`${width}px full amount`).toBe(true);
      }
    }
  }
  // Also verify the real authenticated page, not only the geometry harness.
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  await page.goto('/operations/overview');
  const footer=page.locator('[data-house-condition-footer]');
  const requirements=page.locator('[data-context-requirements]'),journeys=footer.locator('[aria-label="Guest Journeys"]');
  await expect(footer.locator(':scope > *')).toHaveCount(1);
  await expect(requirements).toBeVisible();
  await expect(journeys).toBeVisible();
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    // Guest Journeys still occupies the right side of the shared grid.
    const bounds=await journeys.evaluate(el=>({gap:(el.closest('[data-guest-metrics]')??el.parentElement).getBoundingClientRect().right-el.getBoundingClientRect().right,overflow:document.documentElement.scrollWidth>innerWidth}));
    expect(bounds.overflow,`actual Overview ${width}px overflow`).toBe(false);
    expect(Math.abs(bounds.gap),`actual Overview ${width}px reserved cell`).toBeLessThanOrEqual(2);
    await page.screenshot({path:test.info().outputPath(`actual-overview-${width}.png`),fullPage:true});
  }
});

test('Guest Experience stays aligned and only Overview moves Requirements below turnover',async({page})=>{
  let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
  if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
  expect(login.ok()).toBe(true);
  const asOf=new Date().toISOString();
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date(asOf));
  const section=data=>({state:'CURRENT',source:'Synthetic layout example',date,asOf,data});
  const houseCondition={
    condition:{...section({condition:'STABLE',tone:'CLEAR',signalCount:0,reason:'Synthetic',dataHealth:'COMPLETE'}),
      guestJourneys:{from:'2026-11-21',through:'2026-12-20',uniqueCdmx:95,reachedPuebla:2}},
    priorities:section({population:'COMPLETE',active:25,atRisk:19,criticalAtRisk:0,verificationRequired:6,
      governanceGaps:4,sourceTruth:5,governed:16,ambiguous:0,escalated:0,overdue:0})
  };
  const respond=(path,json)=>page.route('**/api/'+path,route=>route.fulfill({json}));
  await respond('operations/staff-overview*',overviewFixture(date,asOf,houseCondition));
  await respond('integrations/cloudbeds/today?houseCondition=1',{ok:true,date,property:{id:'8335835769864192'},houseCondition});
  await respond('deeper-house?view=risk-count',{atRisk:19});
  await respond('operations/guest-experience-pulse?section=hostelworld',{ok:true,hostelworldReadState:'AVAILABLE',
    hostelworld:{rating:9.28,scale:10,reviewCount:1398,sourceStatus:'CURRENT',asOf:'2026-12-21'},
    reviewCountChange:{state:'AVAILABLE',net:10,fromDate:'2026-12-14',toDate:'2026-12-21'}});
  for(const path of ['/operations/overview','/app']){
    await page.goto(path);
    const grid=page.locator('[data-guest-metrics]');
    for(const text of ['9.28 / 10','1,398 reviews','+10','Dec 14–21','2.11%','30 days through Dec 20, 2026']){
      await expect(grid.getByText(text,{exact:true})).toBeVisible({timeout:15000});
    }
    const overview=path==='/operations/overview';
    const row=page.locator(overview?'[data-overview-context-authority] > [data-context-requirements]':'[data-house-condition-footer] > :first-child');
    await expect(row.getByText('19 at risk · 6 verification required',{exact:true})).toBeVisible();
    await expect(page.getByText('19 at risk · 6 verification required',{exact:true})).toHaveCount(1);
    for(const width of [768,960,1180,390]){
      await page.setViewportSize({width,height:1180});
      const [rating,journeys]=await Promise.all([
        '[data-guest-kpi=hostelworld] b','[aria-label="Guest Journeys"] b'
      ].map(selector=>grid.locator(selector).boundingBox()));
      const requirements=await row.boundingBox();
      if(overview){
        const turnover=await page.getByText('Turnover units',{exact:true}).first().boundingBox();
        const birthday=await page.locator('[data-birthday-card]').boundingBox();
        expect(requirements.y).toBeGreaterThan(turnover.y+turnover.height);
        expect(requirements.y+requirements.height).toBeLessThanOrEqual(birthday.y+1);
        expect(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
        if(width===960)await page.screenshot({path:test.info().outputPath('overview-context.png')});
      }else expect(requirements.y).toBeGreaterThan(journeys.y+journeys.height);
      expect(rating.y).toBeCloseTo(journeys.y,0);
      expect(rating.height).toBeCloseTo(journeys.height,0);
      expect(rating.x+rating.width).toBeLessThan(journeys.x);
      expect(await grid.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
  }
});
