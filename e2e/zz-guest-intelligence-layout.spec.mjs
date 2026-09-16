import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const base=readFileSync(new URL('../src/app/strict311.css',import.meta.url),'utf8');
const correction=readFileSync(new URL('../src/app/operations/guest-intelligence/requests.module.css',import.meta.url),'utf8').replace(/:global\(([^)]+)\)/g,'$1');
test('guest request timestamp, detail and status remain separate at narrow widths',async({page})=>{
 for(const width of [1440,1024,768,390]){
  await page.setViewportSize({width,height:800});
  await page.setContent(`<style>*{box-sizing:border-box}body{margin:0;padding:24px;--mono:monospace;--muted:#666}${base}${correction}</style><section class="requests" style="max-width:560px"><div class="request-row requestRow"><time class="time" datetime="2026-09-15T17:04:41.163Z"><span>15 Sept 2026</span><span>11:04 · CDMX</span></time><div data-detail><b>Synthetic Guest · Room move turnover</b><p>Recorded case details remain readable without timestamp overlap.</p></div><div class="reqowner">Reception</div><div class="promise-state">IN PROGRESS</div></div></section>`);
  const result=await page.locator('.requestRow').evaluate(row=>{
   const time=row.querySelector('time').getBoundingClientRect(),detail=row.querySelector('[data-detail]').getBoundingClientRect(),status=row.querySelector('.promise-state').getBoundingClientRect();
   const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
   return {overflow:document.documentElement.scrollWidth>innerWidth,overlap:overlaps(time,detail)||overlaps(detail,status),clipped:[...row.querySelectorAll('time span,[data-detail],.promise-state')].some(el=>el.scrollWidth>el.clientWidth+1)};
  });
  expect(result,{message:`${width}px`}).toEqual({overflow:false,overlap:false,clipped:false});
 }
});
