import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";

// Geometry harness uses the actual styles; no operational or financial writes.
const overview=readFileSync(new URL("../src/app/operations/overview/overview.module.css",import.meta.url),"utf8");
const financial=readFileSync(new URL("../src/components/OverviewFinancialPulses.module.css",import.meta.url),"utf8");
test("Overview attention leaves no reserved empty cell and preserves narrow reflow",async({page})=>{
  for(const width of [1920,1440,1024,768,390]){
    await page.setViewportSize({width,height:900});
    for(const count of [0,1,2]){
      await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;padding:24px;--mono:monospace;--dark2:#20201d}${overview}${financial}</style><div class="reasonGrid ${count===0?"reasonGridSingle":""}"><div class="heroPulses"><article class="heroPulse"><div class="heroRing">95%</div><div class="heroCopy"><span>Bed Revenue Pulse</span><b>MX$348,031</b><small>95% OF LY PACE · WATCH</small></div></article><article class="heroPulse"><div class="heroRing">254%</div><div class="heroCopy"><span>Bar Revenue Pulse</span><b>MX$33,995</b><small>LIVE · ON PACE</small></div></article></div>${Array.from({length:count},(_,i)=>`<div class="reasonCell"><span>Urgent maintenance</span><b>Operational signal ${i+1}</b><small>Owner · Due same day</small></div>`).join("")}</div>`);
      const bounds=await page.locator(".reasonGrid").evaluate(el=>{
        const last=el.lastElementChild.getBoundingClientRect(),box=el.getBoundingClientRect();
        return {gap:box.right-last.right,overflow:document.documentElement.scrollWidth>innerWidth};
      });
      expect(bounds.overflow,`${width}px / ${count} signals overflow`).toBe(false);
      expect(bounds.gap,`${width}px / ${count} signals unused right column`).toBeLessThanOrEqual(2);
      for(const amount of await page.locator(".heroCopy>b").all()){
        expect(await amount.evaluate(el=>el.scrollWidth<=el.clientWidth),`${width}px full amount`).toBe(true);
      }
    }
  }
});
