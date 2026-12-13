import {test,expect} from '@playwright/test';
import {signInGuestPanelPreview} from './helpers/front-desk-guest-panels.mjs';

const property='8335835769864192';
function period(start,end){
 const dates=[];for(let date=start;date<=end;date=new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10))dates.push(date);
 const days=dates.map(date=>{const net=date==='2026-11-28'?400:1000;return{date,basis:'SAVED_ARCHIVE',net,calendarNet:net,checks:10,units:10,discounts:null,sourceAt:null,contextAt:null,guestAt:null,occupancy:null,guests:null,arrivals:null,taps:null,countries:null,unknownNationality:null,unknownCountry:null,roster:null,events:null,referenceNet:null,referenceDifference:null,limitation:'Synthetic local date-control fixture',hours:Array.from({length:24},(_,i)=>{const hour=(i+7)%24;return{hour,calendarDate:hour<7?new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10):date,net:hour===19?net:0,checks:hour===19?10:0,positiveChecks:hour===19?10:0,zeroChecks:0,units:hour===19?10:0,zeroUnits:0,discounts:null,taps:null,teams:null,bar:null,fd:null,weather:{reports:1,tempC:14,windKmh:null,codes:null,first:null,last:null},products:null}})}});
 return{propertyId:property,propertyName:'Apapacho',currency:'MXN',startDate:start,endDate:end,generatedAt:new Date().toISOString(),reference:{startDate:'2026-11-01',endDate:'2026-11-30',capturedAt:new Date().toISOString(),weatherCapturedAt:new Date().toISOString(),toolsRevision:1,gameRevision:1,sourceSheet:'',sourceHash:'synthetic'},days,comparisons:[],archiveRead:'AVAILABLE',target:{amount:17000,basis:'CURRENT_RULE_CALENDAR_DAY',historicalEffectiveDatesVerified:false}};
}

for(const width of [1440,390])test(`Bar report date controls use real pointer and keyboard selection at ${width}`,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);await page.setViewportSize({width,height:950});
 const reads=[],writes=[];page.on('request',request=>{if(!['GET','HEAD'].includes(request.method()))writes.push(request.method()+' '+new URL(request.url()).pathname)});
 await page.route('https://**/*',route=>route.abort());
 await page.route('**/api/reports/bar-performance?*',async route=>{const q=new URL(route.request().url()).searchParams;reads.push(Object.fromEntries(q));const report=period(q.get('startDate'),q.get('endDate'));if(q.has('compareStartDate'))report.comparison=period(q.get('compareStartDate'),q.get('compareEndDate'));await route.fulfill({json:{ok:true,report}})});
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-21&endDate=2026-11-21&compareStartDate=2026-11-21&compareEndDate=2026-11-21&selectionMode=range');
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
 await load.click();await expect(page.getByRole('region',{name:'Selected period comparison'})).toContainText('Night A · 2026-11-28');await expect(page.getByRole('region',{name:'Selected period comparison'})).toContainText('Night B · 2026-11-21');expect(reads).toHaveLength(1);
 await page.reload();await expect(page.getByLabel(labels[0],{exact:true})).toHaveValue('2026-11-28');await expect(page.getByLabel(labels[2],{exact:true})).toHaveValue('2026-11-21');expect(reads).toHaveLength(1);await load.click();await expect(page.getByRole('region',{name:'Selected period comparison'})).toBeVisible();expect(reads).toHaveLength(2);
 await page.getByLabel('Compare with another period',{exact:true}).uncheck();await expect(page.getByRole('region',{name:'Selected period comparison'})).toHaveCount(0);expect(reads).toHaveLength(2);
 await page.getByLabel(labels[0],{exact:true}).fill('');await load.click();await expect(page.locator('.bar-performance-warning[role=alert]')).toContainText('Period A: choose both');expect(reads).toHaveLength(2);expect(writes).toEqual([]);
});

for(const width of [1440,390])test(`one night versus one night is the normal Bar flow at ${width}`,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);await page.setViewportSize({width,height:950});
 const reads=[],writes=[];page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.method()+' '+new URL(r.url()).pathname)});
 await page.route('https://**/*',route=>route.abort());
 await page.route('**/api/reports/bar-performance?*',async route=>{const q=new URL(route.request().url()).searchParams;reads.push(Object.fromEntries(q));const report=period(q.get('startDate'),q.get('endDate'));if(q.has('compareStartDate'))report.comparison=period(q.get('compareStartDate'),q.get('compareEndDate'));await route.fulfill({json:{ok:true,report}})});
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-01&endDate=2026-11-01');
 await expect(page.getByLabel('Date selection',{exact:true})).toHaveValue('night');await expect(page.locator('input[type=date]')).toHaveCount(1);
 await page.getByLabel('Compare with another night',{exact:true}).check();await expect(page.locator('input[type=date]')).toHaveCount(2);
 await page.getByLabel('Night A',{exact:true}).click();await page.getByRole('dialog',{name:'Choose Night A',exact:true}).getByRole('button',{name:'November 10, 2026',exact:true}).click();await expect(page.getByLabel('Night A',{exact:true})).toHaveValue('2026-11-10');
 await page.getByLabel('Night B',{exact:true}).press('Alt+ArrowDown');for(let i=0;i<4;i++)await page.keyboard.press('ArrowLeft');await page.keyboard.press('Enter');await expect(page.getByLabel('Night B',{exact:true})).toHaveValue('2026-11-17');await expect(page.getByLabel('Night A',{exact:true})).toHaveValue('2026-11-10');
 expect(reads).toEqual([]);const load=page.getByRole('button',{name:'Load saved report',exact:true});await load.click();const comparison=page.getByRole('region',{name:'Selected period comparison'});await expect(comparison).toContainText('Night A · 2026-11-10');await expect(comparison).toContainText('Night B · 2026-11-17');await expect(page.locator('.bar-performance-body > section').first()).toHaveAttribute('aria-label','Performance analysis');await expect(page.locator('.bar-performance-body > section').nth(1)).toHaveAttribute('aria-label','Drink Counter');await expect(page.locator('.bar-performance-body > section').nth(2)).toHaveAttribute('aria-label','Selected period comparison');expect(reads).toEqual([{propertyId:property,startDate:'2026-11-10',endDate:'2026-11-10',compareStartDate:'2026-11-17',compareEndDate:'2026-11-17'}]);
 const columnB=await comparison.locator('thead th').nth(2).boundingBox();expect(columnB.x).toBeGreaterThanOrEqual(0);expect(columnB.x+columnB.width).toBeLessThanOrEqual(width);await page.screenshot({path:`.isolated/night-pair-${width}.png`,fullPage:true});await comparison.screenshot({path:`.isolated/night-pair-comparison-${width}.png`});
 await page.reload();await expect(page.getByLabel('Night A',{exact:true})).toHaveValue('2026-11-10');await expect(page.getByLabel('Night B',{exact:true})).toHaveValue('2026-11-17');await expect(page.locator('input[type=date]')).toHaveCount(2);expect(reads).toHaveLength(1);await load.click();await expect(comparison).toContainText('Night B · 2026-11-17');expect(reads).toHaveLength(2);
 await page.getByLabel('Date selection',{exact:true}).selectOption('range');await expect(page.locator('input[type=date]')).toHaveCount(4);await page.getByLabel('Service date through',{exact:true}).fill('2026-11-12');await page.getByLabel('Compare with through',{exact:true}).fill('2026-11-18');await page.reload();await expect(page.getByLabel('Date selection',{exact:true})).toHaveValue('range');await expect(page.getByLabel('Service date through',{exact:true})).toHaveValue('2026-11-12');await expect(page.getByLabel('Compare with through',{exact:true})).toHaveValue('2026-11-18');
 await page.getByLabel('Date selection',{exact:true}).selectOption('night');await expect(page.locator('input[type=date]')).toHaveCount(2);await load.click();await expect(comparison).toContainText('Night A · 2026-11-10');expect(reads.at(-1)).toEqual({propertyId:property,startDate:'2026-11-10',endDate:'2026-11-10',compareStartDate:'2026-11-17',compareEndDate:'2026-11-17'});
 await page.getByLabel('Compare with another night',{exact:true}).uncheck();await expect(page.locator('input[type=date]')).toHaveCount(1);await expect(comparison).toHaveCount(0);await expect(page.getByRole('heading',{name:'Service night · 2026-11-10',exact:true})).toBeVisible();expect(reads).toHaveLength(3);
 await page.getByLabel('Night A',{exact:true}).fill('');await load.click();await expect(page.getByRole('form',{name:'Bar Performance selection'}).getByRole('alert')).toContainText('Night A: choose a service night');expect(reads).toHaveLength(3);expect(writes).toEqual([]);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});

for(const width of [1440,390])test('automatic weather can retry without losing sales at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);await page.setViewportSize({width,height:950});
 let weatherRequests=0;
 await page.route('**/api/reports/bar-performance?*',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const start=q.get('startDate'),end=q.get('endDate');
  if(q.has('weatherOnly')){
   if(++weatherRequests===1)return route.fulfill({status:502,json:{ok:false}});
   return route.fulfill({json:{ok:true,start,end,readAt:'2026-12-11T15:00:00Z',hours:{[start+'T19']:{reports:1,tempC:17.5}}}});
  }
  const report=period(start,end);
  for(const h of report.days[0].hours)h.weather=null;
  Object.assign(report.days[0],{guests:10,taps:22,events:[{lead:'Synthetic Host',title:'Activity',type:'ACTIVITY',start:'18:00',end:'19:00',unique:null,average:null,peak:null,invitationTasks:[],facts:[]}]});
  await route.fulfill({json:{ok:true,report}});
 });
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-18&endDate=2026-11-18');
 await page.getByRole('button',{name:'Load saved report'}).click();
 const weather=page.getByRole('button',{name:'Retry weather'});
 await expect(weather).toBeVisible();expect(weatherRequests).toBe(1);
 await expect(page.getByText(/Scheduled lead Synthetic Host/).first()).toBeVisible();
 await expect(page.getByText(/Some regional weather could not be loaded/)).toBeVisible();
 await expect(page.locator('.report-kpi').first()).toContainText('1,000.00');
 await weather.click();
 await expect(page.getByText(/Regional weather · MMMX · 1\/24 hours observed/)).toBeVisible();
 await expect(weather).toHaveCount(0);expect(weatherRequests).toBe(2);
 await expect(page.getByRole('cell',{name:/17.5.*MMMX/})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
});

for(const width of [1440,390])test('guest countries line up by night at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);
 await page.setViewportSize({width,height:950});
 const report=period('2026-11-10','2026-11-10');
 report.comparison=period('2026-11-17','2026-11-17');
 const row=(code,name,represented,nationality=0)=>({code,name,represented,nationality,residenceFallback:represented-nationality,taps:null});
 report.days[0].countries=[row('GB','United Kingdom',26,1),row('AU','Australia',15),row('US','United States',18)];
 report.comparison.days[0].countries=[row('AU','Australia',21),row('GB','United Kingdom',19),row('US','United States',18),row('CA','Canada',9)];
 await page.route('**/api/reports/bar-performance?*',route=>route.fulfill({json:{ok:true,report}}));
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-10&endDate=2026-11-10&compareStartDate=2026-11-17&compareEndDate=2026-11-17');
 await page.getByRole('button',{name:'Load saved report',exact:true}).click();
 const section=page.locator('.bar-country-comparison');
 await section.locator('summary').click();
 const table=section.getByRole('table',{name:'Guest counts by country'});
 await expect(table.getByRole('columnheader')).toHaveText(['Country','Nov 10','Nov 17','Change']);
 expect(await table.getByRole('row',{name:/United Kingdom/}).getByRole('cell').allInnerTexts()).toEqual(['26','19','-7']);
 await expect(table.locator('tbody td:last-child')).toHaveText(['-7','+6','0','+9']);
 await section.screenshot({path:'.isolated/countries-'+width+'.png'});
 await section.getByLabel('Show country sources').check();
 await expect(table.getByText('1 / 25',{exact:true})).toBeVisible();
 expect(await table.evaluate(t=>t.getBoundingClientRect().right<=innerWidth && t.scrollWidth<=t.clientWidth+1)).toBe(true);
 await section.getByLabel('Show country sources').uncheck();
 await expect(table.getByText('1 / 25',{exact:true})).toBeHidden();
 await page.getByText('Planned staffing and activities',{exact:true}).click();
 await expect(page.getByText('Roster history unavailable.').first()).toBeVisible();
 await page.reload();
 await page.getByRole('button',{name:'Load saved report',exact:true}).click();
 await section.locator('summary').click();
 await expect(table.locator('tbody td:last-child')).toHaveText(['-7','+6','0','+9']);
});

for(const width of [1440,390])test('published shifts and activities compare side by side at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);
 await page.setViewportSize({width,height:950});
 const report=period('2026-11-10','2026-11-10');
 report.comparison=period('2026-11-17','2026-11-17');
 const [a,b]=[report.days[0],report.comparison.days[0]];
 for(const d of [a,b]){
  const early=d===a;
  const shift=(position,person,start,end,dept='Bar')=>({position,person,start,end,function:dept,date:d.date,endDate:end<start?d.hours.at(-1).calendarDate:d.date,status:'PUBLISHED',knownIdentity:true});
  d.roster=[shift('Bar Closing',early?'Alex':'Bo','17:00','00:00'),
    shift('Bar opening coverage',early?'Bo':'Alex','13:00','20:00'),
    shift(early?'Terrace coverage · Nov 10':'Terrace · Nov 17','Sam','19:00','00:00'),
    shift('FD Volunteer AM','Jordan','11:00','16:00','Front Desk')];
  if(!early)d.roster.push(shift('Barback · Nov 17','Remy','21:00','05:00'));
  d.events=[{title:'Trivia',type:'ACTIVITY',start:'19:30',end:'23:00',lead:early?null:'Host B',unique:early?null:32,average:early?0:30,peak:early?50:45,notes:early?'':'Team feedback',invitationTasks:[],facts:[]}];
 }
 await page.route('**/api/reports/bar-performance?*',route=>route.fulfill({json:{ok:true,report}}));
 await page.goto('/tools/reports/bar-performance?startDate='+a.date+'&endDate='+a.date+'&compareStartDate='+b.date+'&compareEndDate='+b.date);
 const section=page.locator('.bar-staff-comparison');
 const open=async()=>{
  await page.getByRole('button',{name:'Load saved report',exact:true}).click();
  await section.getByText('Planned staffing and activities',{exact:true}).click();
  await expect(section.getByRole('row',{name:'Opening Bo Alex'})).toBeVisible();
  await expect(section.getByRole('row',{name:'Terrace Sam Sam'})).toBeVisible();
  await expect(section.getByRole('row',{name:'Unique participants Unknown 32'})).toBeVisible();
 };
 await open();
 await section.screenshot({path:'.isolated/compare-staff-'+width+'.png'});
 await section.getByText('View notes').click();
 await expect(section.getByText('Team feedback')).toBeInViewport();
 await section.getByText('View notes').click();
 await section.getByLabel('Show shift details').check();
 await expect(section.getByText(/21:00–05:00 · ends 2026-11-18/)).toBeVisible();
 await section.getByText('View notes').click();
 await expect(section.getByText('Team feedback')).toBeVisible();
 expect(await section.locator('table').evaluateAll(tables=>tables.length===2&&tables.every(t=>t.getBoundingClientRect().right<=innerWidth && t.scrollWidth<=t.clientWidth+1))).toBe(true);
 await page.reload();
 await open();
});

for(const width of [1440,390])test('November to December stays open and weather loads for both nights at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);
 await page.setViewportSize({width,height:950});
 await page.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));
 const reads=[],weather=[];
 await page.route('**/api/reports/bar-performance?*',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const start=q.get('startDate'),end=q.get('endDate');
  if(q.has('weatherOnly')){
   weather.push(start);
   return route.fulfill({json:{ok:true,start,end,readAt:'2026-12-11T18:00:00Z',hours:{[start+'T19']:{reports:1,tempC:start==='2026-12-03'?16:19}}}});
  }
  reads.push(start);
  const report=period(start,end);
  report.comparison=period(q.get('compareStartDate'),q.get('compareEndDate'));
  for(const d of [...report.days,...report.comparison.days])for(const h of d.hours)h.weather=null;
  return route.fulfill({json:{ok:true,report}});
 });
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-30&endDate=2026-11-30&compareStartDate=2026-11-30&compareEndDate=2026-11-30');
 for(const [label,day] of [['Night B',10],['Night A',3]]){
  await page.getByRole('button',{name:'Open calendar for '+label}).click();
  const dialog=page.getByRole('dialog',{name:'Choose '+label});
  const next=dialog.getByRole('button',{name:'Next month'});
  await next.click();
  await expect(dialog.getByText('December 2026')).toBeVisible({timeout:2000});
  await expect(next).toBeDisabled();
  await expect(dialog.getByRole('button',{name:'December 12, 2026'})).toBeDisabled();
  await dialog.getByRole('button',{name:'Previous month'}).click();
  await next.click();
  await dialog.getByRole('button',{name:'December '+day+', 2026',exact:true}).click();
  await expect(page.getByLabel(label,{exact:true})).toHaveValue('2026-12-'+String(day).padStart(2,'0'));
 }
 expect(reads).toEqual([]);expect(weather).toEqual([]);
 await page.getByRole('button',{name:'Load saved report'}).click();
 const row=page.getByRole('row',{name:/Mean 18:00/});
 await expect(row.getByRole('cell')).toHaveText(['16 · 1/6 observed hours','19 · 1/6 observed hours']);
 expect(weather.sort()).toEqual(['2026-12-03','2026-12-10']);expect(reads).toHaveLength(1);
 await page.getByLabel('Compare with another night',{exact:true}).uncheck();
 await expect(page.getByRole('region',{name:'Selected period comparison'})).toHaveCount(0);
 await expect(page.getByRole('cell',{name:/16\.0.*MMMX/})).toBeVisible();
 expect(weather).toHaveLength(2);
});

async function checkReportLayout(page,width){
 const body=page.locator('.bar-performance-body');
 await expect(body.locator('.bar-stories:not(.bar-operating-story)')).toBeVisible();
 await expect(body.locator('.bar-operating-story')).toBeVisible();
 await expect(body.locator('.bar-pulse')).toHaveAttribute('href','#drink-counter');
 await expect(body.locator('#bar-evidence > section > details')).not.toHaveAttribute('open','');
 const records=body.locator('#bar-evidence > section > details > summary');
 await records.click();
 await expect(body.locator('#bar-evidence .bar-performance-table tbody td').first()).toBeVisible();
 const problems=await body.evaluate(el=>[...el.querySelectorAll('th,td,.bar-takeaway,.bar-pulse,.bar-analysis-table,.bar-performance-table,.bar-highlights')].filter(cell=>{
  if(cell.closest('details:not([open])')||[cell,cell.closest('thead')].some(node=>node&&getComputedStyle(node).clipPath==='inset(50%)'))return false;
  const box=cell.getBoundingClientRect();
  return box.width>0&&(box.right>innerWidth+1||box.left<0||cell.scrollWidth>cell.clientWidth+1||parseFloat(getComputedStyle(cell).fontSize)<13);
 }).map(c=>c.textContent.slice(0,40)));
 await records.click();
 if(width<=420){
  const first=body.locator('.bar-analysis > .bar-analysis-table tbody tr').first();
  const labels=await first.locator('td').evaluateAll(cells=>cells.map(c=>getComputedStyle(c,'::before').content.replaceAll('"','')));
  expect(labels).toEqual(await body.locator('.bar-analysis > .bar-analysis-table thead th:not(:first-child)').allTextContents());
 }
 await body.locator('.bar-takeaway').screenshot({path:'.isolated/brief-'+width+'.png'});
 expect(problems).toEqual([]);
 await body.locator('.bar-counter').screenshot({path:'.isolated/counter-'+width+'.png'});
}
for(const width of [1440,834,390])test('night analysis follows the loaded dates and hourly evidence at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);
 await page.setViewportSize({width,height:950});
 await page.route('**/api/reports/bar-performance?*',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const getNight=date=>{
   const report=period(date,date),d=report.days[0];
   if(date==='2026-11-20'){d.hours[0].net=null;d.net=null;return report;}
   const better=date==='2026-11-21';
   report.counter=[{date,paid:57,entries:7,average:60,baseline:[1,2,3,4].map(n=>({date:'2026-10-0'+n,paid:60,entries:60})),status:'Inconsistent',
    gap:{hour:22,entries:7,paid:57,sales:7200,past:[{date:'2026-10-01',entries:60,paid:60}]}}];
   const h=d.hours.find(h=>h.hour===19);
   h.zeroChecks=better?0:4;
   h.positiveChecks=h.checks-h.zeroChecks;
   h.products=[{name:better?'House special':'Lager',category:better?'Cocktails':'Beer',net:h.net,units:10,zeroUnits:h.zeroChecks}];
   return report;
  };
  const report=getNight(q.get('startDate'));
  if(q.has('compareStartDate'))report.comparison=getNight(q.get('compareStartDate'));
  await route.fulfill({json:{ok:true,report}});
 });
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-28&endDate=2026-11-28&compareStartDate=2026-11-21&compareEndDate=2026-11-21');
 const load=page.getByRole('button',{name:'Load saved report'});
 const analysis=page.getByRole('region',{name:'Performance analysis'});
 const takeaway=analysis.getByRole('heading',{name:'Executive Takeaway'});
 await load.click();
 await expect(takeaway).toBeVisible();
 const counter=page.getByRole('region',{name:'Drink Counter'});
 await expect(counter).toContainText('7 entries during 57 paying checks');
 await expect(counter).toContainText('Inconsistent');
 await checkReportLayout(page,width);
 await expect(analysis.locator('.bar-pulse')).toContainText('7 entries for 57 paying checks');
 await counter.getByText('Compare earlier nights').first().click();
 await expect(counter.getByText(/2026-10-01 · 60 entries/).first()).toBeVisible();
 await expect(analysis).toContainText('Sales per paid unit');
 await expect(analysis).toContainText('Nov 21 · We sold MX$600 more');
 await expect(analysis).toContainText('Average spend accounted for more');
 await expect(analysis).toContainText('Paying checks went from 6 to 10');
 await expect(analysis).toContainText('House special');
 await analysis.locator('summary').click();
 await expect(analysis).toContainText('Airport');
 await expect(analysis.locator('b').filter({hasText:'14 → 14'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 await analysis.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-105));
 await page.screenshot({path:'.isolated/analysis-'+width+'.png'});
 await page.reload();
 await load.click();
 await expect(takeaway).toBeVisible();
 await expect(analysis).toContainText('MX$600 more');
 await page.getByLabel('Night B',{exact:true}).fill('2026-11-28');
 await expect(analysis).toHaveCount(0);
 await page.getByLabel('Night A',{exact:true}).fill('2026-11-21');
 await load.click();
 await expect(takeaway).toBeVisible();
 await expect(analysis).toContainText('Nov 28 · We sold MX$600 less');
 await page.getByLabel('Night B',{exact:true}).fill('2026-11-21');
 await load.click();
 await expect(takeaway).toBeVisible();
 await expect(analysis).toContainText('Both selections cover the same night');
 await page.getByLabel('Night B',{exact:true}).fill('2026-11-20');
 await load.click();
 await expect(takeaway).toBeVisible();
 await expect(analysis).toContainText('do not add up for Nov 20, 2026');
 await expect(analysis).not.toContainText('Nov 20 · We sold');
 await page.getByLabel('Compare with another night',{exact:true}).uncheck();
 await expect(analysis).toHaveCount(0);
});

for(const width of [1440,834,390])test('bar analysis compares ranges and restores weekly dates at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);
 await page.setViewportSize({width,height:950});
 await page.route('**/api/reports/bar-performance?*',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const report=period(q.get('startDate'),q.get('endDate'));
  report.comparison=period(q.get('compareStartDate'),q.get('compareEndDate'));
  for(const p of [report,report.comparison])for(const d of p.days){
   const h=d.hours.find(h=>h.hour===19);
   h.products=[{name:'House special',category:'Apapacho Classics and Specials',net:h.net,units:10,zeroUnits:0}];
  }
  await route.fulfill({json:{ok:true,report}});
 });
 await page.goto('/tools/reports/bar-performance?startDate=2026-11-20&endDate=2026-11-21&compareStartDate=2026-11-27&compareEndDate=2026-11-28&selectionMode=range');
 const load=page.getByRole('button',{name:'Load saved report'});
 const analysis=page.getByRole('region',{name:'Performance analysis'});
 const takeaway=analysis.getByRole('heading',{name:'Executive Takeaway'});
 await load.click();
 await expect(takeaway).toBeVisible();
 await expect(page.getByRole('region',{name:'Drink Counter'})).toContainText('Insufficient data');
 await expect(analysis.locator('.bar-pulse')).toContainText('No counter records available');
 await checkReportLayout(page,width);
 await analysis.getByText('Sales by matching weekday').click();
 await expect(analysis).toContainText('Sales per paid unit');
 await expect(analysis).toContainText('Nov 27–28 · We sold MX$600 less');
 await expect(analysis).toContainText('Largest change on matching weekdays');
 await expect(analysis).toContainText('Average paying check');
 await expect(analysis).toContainText('Classics & specials share');
 await analysis.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-105));
 await page.screenshot({path:'.isolated/range-analysis-'+width+'.png'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
 await page.getByLabel('Service date from',{exact:true}).fill('2026-11-19');
 await expect(analysis).toHaveCount(0);
 await load.click();
 await expect(takeaway).toBeVisible();
 await expect(analysis).toContainText('MX$300 less per night');
 await page.getByRole('button',{name:'Compare latest completed nights with last week'}).click();
 await expect(analysis).toHaveCount(0);
 const q=new URL(page.url()).searchParams;
 for(const [a,b] of [['startDate','compareStartDate'],['endDate','compareEndDate']])expect(Date.parse(q.get(b))-Date.parse(q.get(a))).toBe(7*86400000);
 await page.reload();
 await expect(page.getByLabel('Service date from',{exact:true})).toHaveValue(q.get('startDate'));
 await expect(page.getByLabel('Compare with through',{exact:true})).toHaveValue(q.get('compareEndDate'));
 await load.click();
 await expect(analysis).toBeVisible();
 await expect(takeaway).toBeVisible();
});

for(const width of [1440,834,390])test('automatic executive summary for one selection at '+width,async({page,baseURL})=>{
 await signInGuestPanelPreview(page,baseURL);
 await page.setViewportSize({width,height:950});
 const reads=[],weather=[];
 await page.route('**/api/reports/bar-performance?*',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const start=q.get('startDate'),end=q.get('endDate');
  if(q.has('weatherOnly')){
   weather.push(start);
   return route.fulfill({json:{ok:true,start,end,readAt:'2026-12-05T19:00:00Z',hours:{[start+'T19']:{tempC:start==='2026-11-28'?12:18,reports:1}}}});
  }
  reads.push(start);
  const report=period(start,end);
  const prior=period('2026-11-21',start===end?'2026-11-21':'2026-11-22');
  [prior,report].forEach((p,i)=>p.days.forEach((d,j)=>{
   d.events=[{title:i?'Trivia':'Beer Pong',type:'ACTIVITY',status:'PUBLISHED',start:'19:30',end:'22:30',facts:[],invitationTasks:[],allInvites:0,doneInvites:0,notes:'',unique:null,average:null,peak:null}];
   d.occupancy=i?91:87;d.guests=100;
   d.countries=['Australia','Canada'].map((name,k)=>({name,code:name,represented:k===i?60:40,nationality:k===i?60:40,residenceFallback:0,taps:null}));
   d.unknownCountry=0;
   if(!j)d.hours.find(h=>h.hour===19).weather=null;
  }));
  await route.fulfill({json:{ok:true,report:{...report,weekdayBaseline:prior}}});
 });
 const load=page.getByRole('button',{name:'Load saved report'});
 const area=page.getByRole('region',{name:'Performance analysis'});
 for(const end of ['2026-11-28','2026-11-29']){
  await page.goto('/tools/reports/bar-performance?startDate=2026-11-28&endDate='+end+(end==='2026-11-29'?'&selectionMode=range':''));
  await load.click();
  await expect(area.getByRole('heading',{name:'Executive Takeaway'})).toBeVisible();
  await expect(area).toContainText('Previous matching weekdays');
  await expect(area).toContainText('91%');
  await expect(area).toContainText('Trivia');
  await expect(area).toContainText('20 percentage points');
  await expect(area).toContainText('cooler');
  await expect(area).toContainText('MX$600 less');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await area.evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-105));
  await page.screenshot({path:'.isolated/automatic-'+end+'-'+width+'.png'});
  await area.locator('.bar-operating-story').screenshot({path:'.isolated/context-'+end+'-'+width+'.png'});
  expect(new URL(page.url()).searchParams.has('compareStartDate')).toBe(false);
 }
 await page.reload();await load.click();
 await expect(area).toContainText('20 percentage points');
 await expect(area).toContainText('cooler');
 expect(reads).toHaveLength(3);expect(weather).toHaveLength(6);
});
