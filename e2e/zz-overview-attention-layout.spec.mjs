import {test,expect} from "@playwright/test";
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
  await expect(footer).toBeVisible();await expect(footer.locator(':scope > *')).toHaveCount(2);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    const bounds=await footer.evaluate(el=>({gap:el.getBoundingClientRect().right-el.lastElementChild.getBoundingClientRect().right,overflow:document.documentElement.scrollWidth>innerWidth}));
    expect(bounds.overflow,`actual Overview ${width}px overflow`).toBe(false);
    expect(bounds.gap,`actual Overview ${width}px reserved cell`).toBeLessThanOrEqual(2);
    await page.screenshot({path:test.info().outputPath(`actual-overview-${width}.png`),fullPage:true});
  }
});
