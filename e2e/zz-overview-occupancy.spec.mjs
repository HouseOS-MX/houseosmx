import {test,expect} from '@playwright/test';
import {overviewFixture} from './overview-fixture.mjs';

test.use({hasTouch:true,viewport:{width:960,height:1280}});
test('managers can inspect all four occupancy figures and Front Desk stays unchanged',async({page},info)=>{
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});
 if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});
 expect(login.ok()).toBe(true);
 const now=new Date('2026-12-26T20:00:00Z'),date='2026-12-26',asOf=now.toISOString();
 await page.clock.setFixedTime(now);
 const controls={pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},blockedBeds:0,event:{recorded:15,required:15,atRisk:0,blockers:0},turnover:{total:2,atRisk:0,inspectionDue:0}};
 const sample=overviewFixture(date,asOf,{
  coverage:{state:'CURRENT',date,asOf,data:{scope:'PROPERTY',scheduleStatus:'PUBLISHED',cleaningPositions:[],
   shifts:[{id:'bar1',function:'Bar',position:'Bar',person:'Sample Person',personId:'sample-person',start:'12:00',end:'19:00',date,active:false}]}},
  condition:{state:'CURRENT',date,asOf,data:{condition:'STABLE',tone:'CLEAR',signalCount:0,reason:'Synthetic',dataHealth:'COMPLETE',controls},
   guestJourneys:{from:'2026-11-21',through:'2026-12-20',uniqueCdmx:95,reachedPuebla:2}},
  preflights:{operatingDate:date,calendarDate:date,items:[{kind:'ACTIVITY',name:'Walking tour',ready:true},{kind:'EVENT',name:'Rooftop dinner',ready:false}]},
  priorities:{state:'CURRENT',date,asOf,data:{active:25,atRisk:19,verificationRequired:6}}
 });
 await page.route('**/api/operations/house-bar-goal',route=>route.fulfill({json:{ok:true,date,asOf,percent:24.2,pace:'BEHIND'}}));
 await page.route('**/api/operations/guest-experience-pulse?section=hostelworld',route=>route.fulfill({json:{ok:true,hostelworldReadState:'AVAILABLE',
  hostelworld:{rating:9.28,scale:10,reviewCount:1398,sourceStatus:'CURRENT',asOf:'2026-12-21'},
  reviewCountChange:{state:'AVAILABLE',net:10,fromDate:'2026-12-14',toDate:'2026-12-21'}}}));
 await page.route('**/api/deeper-house?view=risk-count',route=>route.fulfill({json:{atRisk:19}}));
 let releaseCondition,photoReads=0;
 const condition=new Promise(resolve=>{releaseCondition=resolve;});
 await page.route('**/api/operations/staff-overview*',async route=>{
  await condition;
  await route.fulfill({json:sample});
 });
 await page.route('**/api/staff-photos/sample-person*',route=>{photoReads++;return route.fulfill({status:404})});
 let stale=false,bookings=[92,82,69,67];
 await page.route('**/api/operations/overview-occupancy',route=>route.fulfill({json:{
  ok:true,asOf:stale?'2026-12-26T19:00:00Z':asOf,
  days:bookings.map((booked,index)=>({date:'2026-12-'+(26+index),booked,capacity:100,percent:booked}))
 }}));
 // Keep the roster below the fold from the very first render.
 await page.setViewportSize({width:390,height:640});
 const firstRead=page.waitForRequest('**/api/operations/staff-overview*');
 await page.goto('/operations/overview',{waitUntil:'domcontentloaded'});
 const strip=page.getByRole('region',{name:'Booked occupancy'}),buttons=strip.getByRole('button');
 // A slow condition stream must not block the saved occupancy read.
 await firstRead;
 try{await expect(buttons.first()).toHaveAccessibleName(/Today occupancy .*92%/,{timeout:5000});}
 finally{releaseCondition();}
 await expect(buttons).toHaveCount(4);
 await expect(strip.getByText('Occupancy',{exact:true})).toBeVisible();
 await expect(page.getByText('9.28 / 10',{exact:true}).first()).toBeVisible();
 const person=page.locator('[data-overview-slot=coverage]').getByText('Sample Person',{exact:true}).first();
 await expect(person).toBeVisible();
 await expect(person).not.toBeInViewport();
 expect(photoReads).toBe(0);
 await person.scrollIntoViewIfNeeded();
 await expect.poll(()=>photoReads).toBe(1);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.setViewportSize({width:960,height:1280});
 const dialog=page.getByRole('dialog',{name:'Booked occupancy'});
 for(const [i,target] of [90,85,80,65].entries()){
  await buttons.nth(i).tap();
  await expect(dialog).toContainText('Target '+target+'%');
  if(i===2)await expect(dialog).toContainText('11 more needed');
  await dialog.getByRole('button',{name:'Close occupancy details'}).tap();
 }
 for(const width of [960,820,744,390]){
  await page.setViewportSize({width,height:1180});
  const rects=await buttons.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().toJSON()));
  expect(rects.every(r=>r.y===rects[0].y&&r.height>=44&&r.x+r.width<=width)).toBe(true);
  const card=page.locator('[data-overview-slot=condition] .card').first();
  const [revenue,experience,occupancy,preflights]=await Promise.all([
   card.locator('[data-overview-hero-revenue-pulses]'),card.locator('[data-guest-metrics]'),strip,card.locator('[data-house-preflights]')
  ].map(section=>section.boundingBox()));
  expect(revenue.y+revenue.height).toBeLessThanOrEqual(experience.y);
  expect(experience.y+experience.height).toBeLessThan(occupancy.y);
  expect(occupancy.y+occupancy.height).toBeLessThanOrEqual(preflights.y);
  expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  const sizes=await card.evaluate(el=>{
   // Compare natural content height with the same card before adding the occupancy row.
   const copy=el.cloneNode(true);
   copy.style.cssText='position:absolute;visibility:hidden;flex:none;width:'+el.getBoundingClientRect().width+'px';
   el.parentElement.appendChild(copy);
   const after=copy.getBoundingClientRect().height;
   copy.querySelector('[aria-label="Booked occupancy"]').remove();
   copy.classList.remove(...[...copy.classList].filter(c=>c.includes('withOccupancy')));
   const before=copy.getBoundingClientRect().height;
   copy.remove();
   return {before,after};
  });
  expect(sizes.after,JSON.stringify({width,...sizes})).toBeLessThanOrEqual(sizes.before+1);
  if(width===960)await card.screenshot({path:info.outputPath('occupancy.png')});
 }
 await page.reload();
 await expect(buttons.first()).toHaveAccessibleName(/Today occupancy .*92%/);
 const ringColors=()=>strip.locator('[data-tone]').evaluateAll(rings=>rings.map(r=>getComputedStyle(r).getPropertyValue('--tone').trim()));
 const colors=await ringColors();
 expect(new Set(colors).size).toBe(3);
 await expect(strip.locator('[data-tone=risk]').first()).toHaveCSS('background-image',/rgb\(139, 70, 57\)/);
 await expect(page.locator('[data-house-bar-goal] [data-pace=BEHIND]')).toHaveCSS('background-color','rgb(242, 201, 76)');
 stale=true;
 await page.reload();
 await expect(strip.getByText('Stale',{exact:true})).toBeVisible();
 expect(await ringColors()).toEqual(colors);
 await buttons.first().tap();
 await expect(dialog).toContainText('Last confirmed');
 await dialog.getByRole('button',{name:'Close occupancy details'}).tap();
 bookings=bookings.slice(0,3);
 await page.reload();
 await expect(buttons.last()).toHaveAccessibleName(/Unavailable/);
 await expect(buttons.last().locator('[data-tone]')).toHaveAttribute('data-tone','neutral');
 expect((await ringColors()).slice(0,3)).toEqual(colors.slice(0,3));
 await page.goto('/app');
 await expect(page.getByRole('heading',{name:'Front Desk',exact:true})).toBeVisible();
 await expect(strip).toHaveCount(0);
});
