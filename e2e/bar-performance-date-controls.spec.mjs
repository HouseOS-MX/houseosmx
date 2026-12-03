import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

const property='8335835769864192';
function period(start,end){
 const dates=[];for(let date=start;date<=end;date=new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10))dates.push(date);
 const days=dates.map(date=>{const net=date==='2026-11-28'?400:1000;return{date,basis:'SAVED_ARCHIVE',net,calendarNet:net,checks:10,units:10,discounts:null,sourceAt:null,contextAt:null,guestAt:null,occupancy:null,guests:null,arrivals:null,taps:null,countries:null,unknownNationality:null,unknownCountry:null,roster:null,events:null,referenceNet:null,referenceDifference:null,limitation:'Synthetic local date-control fixture',hours:Array.from({length:24},(_,i)=>{const hour=(i+7)%24;return{hour,calendarDate:hour<7?new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10):date,net:hour===19?net:0,checks:hour===19?10:0,positiveChecks:hour===19?10:0,zeroChecks:0,units:hour===19?10:0,zeroUnits:0,discounts:null,taps:null,teams:null,bar:null,fd:null,weather:null,products:null}})}});
 return{propertyId:property,propertyName:'Apapacho',currency:'MXN',startDate:start,endDate:end,generatedAt:new Date().toISOString(),reference:{startDate:'2026-11-01',endDate:'2026-11-30',capturedAt:new Date().toISOString(),weatherCapturedAt:new Date().toISOString(),toolsRevision:1,gameRevision:1,sourceSheet:'',sourceHash:'synthetic'},days,comparisons:[],archiveRead:'AVAILABLE',target:{amount:17000,basis:'CURRENT_RULE_CALENDAR_DAY',historicalEffectiveDatesVerified:false}};
}

for(const width of [1440,390])test(`Bar report date controls use real pointer and keyboard selection at ${width}`,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);await page.setViewportSize({width,height:950});
 const reads=[],writes=[];page.on('request',request=>{if(!['GET','HEAD'].includes(request.method()))writes.push(request.method()+' '+new URL(request.url()).pathname)});
 await page.route('https://**/*',route=>route.abort());
 await page.route('**/api/reports/bar-performance?*',async route=>{const q=new URL(route.request().url()).searchParams;reads.push(Object.fromEntries(q));const report=period(q.get('startDate'),q.get('endDate'));if(q.has('compareStartDate'))report.comparison=period(q.get('compareStartDate'),q.get('compareEndDate'));await route.fulfill({json:{ok:true,report}})});
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-21&endDate=2026-11-21&compareStartDate=2026-11-21&compareEndDate=2026-11-21');
 const labels=['Service date from','Service date through','Compare with from','Compare with through'];
 for(const label of labels)await expect(page.getByLabel(label,{exact:true})).toHaveValue('2026-11-21');expect(reads).toEqual([]);
 async function pick(label,day){await page.getByLabel(label,{exact:true}).click();const calendar=page.getByRole('dialog',{name:'Choose '+label,exact:true});await expect(calendar).toBeVisible();if(width===390){const box=await calendar.boundingBox();expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(page.viewportSize().height-70);}await calendar.getByRole('button',{name:day,exact:true}).click();await expect(calendar).toHaveCount(0)}
 await pick(labels[0],'November 28, 2026');await expect(page.getByLabel(labels[0],{exact:true})).toHaveValue('2026-11-28');await expect(page.getByLabel(labels[1],{exact:true})).toHaveValue('2026-11-21');
 await page.getByRole('button',{name:'Load saved report',exact:true}).click();await expect(page.locator('.bar-performance-warning[role=alert]')).toContainText('Period A: Through must be the same day');expect(reads).toHaveLength(0);
 await pick(labels[1],'November 28, 2026');
 // Keyboard opens the same visible calendar, moves a real day and commits it.
 for(const label of labels){const before=await page.getByLabel(label,{exact:true}).inputValue();await page.getByLabel(label,{exact:true}).focus();await page.getByLabel(label,{exact:true}).press('Alt+ArrowDown');const calendar=page.getByRole('dialog',{name:'Choose '+label,exact:true});await expect(calendar).toBeVisible();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');const after=new Date(Date.parse(before+'T12:00Z')+86400000).toISOString().slice(0,10);await expect(page.getByLabel(label,{exact:true})).toHaveValue(after);await pick(label,new Intl.DateTimeFormat('en',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(before+'T12:00Z')));}
 await pick(labels[2],'November 7, 2026');await pick(labels[3],'November 8, 2026');await expect(page.getByLabel(labels[0],{exact:true})).toHaveValue('2026-11-28');
 await page.getByRole('button',{name:'Use November 21 for Period B',exact:true}).click();await expect(page.getByLabel(labels[0],{exact:true})).toHaveValue('2026-11-28');await expect(page.getByLabel(labels[2],{exact:true})).toHaveValue('2026-11-21');
 await page.getByRole('button',{name:'Use November 28 for Period A',exact:true}).click();await expect(page.getByLabel(labels[2],{exact:true})).toHaveValue('2026-11-21');expect(reads).toHaveLength(0);
 const groups=page.locator('fieldset.bar-performance-period'),load=page.getByRole('button',{name:'Load saved report',exact:true});const last=await groups.last().boundingBox(),button=await load.boundingBox();expect(button.y).toBeGreaterThan(last.y+last.height);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 await load.click();await expect(page.getByRole('region',{name:'Selected period comparison'})).toContainText('Period A · 2026-11-28');await expect(page.getByRole('region',{name:'Selected period comparison'})).toContainText('Period B · 2026-11-21');expect(reads).toHaveLength(1);
 await page.reload();await expect(page.getByLabel(labels[0],{exact:true})).toHaveValue('2026-11-28');await expect(page.getByLabel(labels[2],{exact:true})).toHaveValue('2026-11-21');expect(reads).toHaveLength(1);await load.click();await expect(page.getByRole('region',{name:'Selected period comparison'})).toBeVisible();expect(reads).toHaveLength(2);
 await page.getByLabel('Compare with another period',{exact:true}).uncheck();await expect(page.getByRole('region',{name:'Selected period comparison'})).toHaveCount(0);expect(reads).toHaveLength(2);
 await page.getByLabel(labels[0],{exact:true}).fill('');await load.click();await expect(page.locator('.bar-performance-warning[role=alert]')).toContainText('Period A: choose both');expect(reads).toHaveLength(2);expect(writes).toEqual([]);
});
