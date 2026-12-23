import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
import {overviewFixture} from './overview-fixture.mjs';
const {apapacho}=createRequire(import.meta.url)('../src/config/properties/apapacho.ts');
const counts={1:1,2:6,3:1,4:6,5:4,6:6,7:4,8:6,9:4,10:6,11:0,12:6,13:4,14:6,15:4,16:6,17:4,18:1,19:6,20:4,21:6,22:1,23:6,24:8,25:6,26:1,27:1};
const states=['OCCUPIED','INCOMING','VACANT','CLEANING','INSPECTION','BLOCKED','UNKNOWN'];
function inventory(date,stamp){return{propertyId:'8335835769864192',date,asOf:stamp,confirmedAt:stamp,current:true,unplacedUnits:2,rooms:apapacho.rooms.map(room=>({roomId:room.id,mappingUnknown:counts[+room.id.slice(5)]===0,units:Array.from({length:counts[+room.id.slice(5)]},(_,i)=>({unitId:'synthetic-'+room.id+'-'+i,bedNumber:room.kind==='PRIVATE'?null:i+1,state:states[(+room.id.slice(5)+i)%7],cloudbedsBlock:states[(+room.id.slice(5)+i)%7]==='BLOCKED',houseHold:room.id==='room-20'&&i===2,inspectedToday:i===0,reason:'Synthetic isolated exact-unit evidence'}))}))};}
for(const width of[1440,1180,820,390])test('common static inventory across all five URLs, refresh and expiry at '+width,async({page,baseURL},testInfo)=>{
 const stamp=new Date().toISOString(),date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
 await page.clock.setFixedTime(new Date(stamp));await page.setViewportSize({width,height:1000});
 const glyph=await page.request.get('/icons/house-inventory-person.svg');expect(glyph.ok()).toBe(true);expect(await glyph.text()).not.toContain('id="hollow"');
 let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});expect(login.ok()).toBe(true);
 const token=login.headers()['set-cookie']?.match(/(?:^|,\s*)houseos_session=([^;]+)/)?.[1];expect(token).toBeTruthy();await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 const map=inventory(date,stamp),queue={ok:true,property:{id:map.propertyId,name:'Synthetic'},date,asOf:stamp,sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:0,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[],arrivalReadiness:[],physicalBlocks:{status:'CURRENT',unitIds:[]},inventoryMap:map};
 const privateRoom=map.rooms.find(room=>room.roomId==='room-1').units[0];
 privateRoom.state='INSPECTION';privateRoom.inspectedToday=false;
 const held=map.rooms.find(room=>room.roomId==='room-7').units[2];
 Object.assign(held,{state:'BLOCKED',occupancy:'OCCUPIED',houseHold:true,cloudbedsBlock:false});
 const sampleRoom=map.rooms.find(room=>room.roomId==='room-2');
 const sampleStates=['OCCUPIED','OCCUPIED','INSPECTION','INSPECTION','VACANT','VACANT'];
 sampleRoom.units.forEach((unit,index)=>{unit.state=sampleStates[index];unit.cloudbedsBlock=false;unit.inspectedToday=unit.state==='VACANT'});
 for(const unit of [sampleRoom.units[5],map.rooms.find(room=>room.roomId==='room-18').units[0]]){
  Object.assign(unit,{state:'ASSIGNED',cloudbedsBlock:false,occupancy:'VACANT',pendingArrivalCount:1,entryHold:'Do Not Disturb',inspectedToday:false,reason:'Do Not Disturb'});
 }
 const pms={ok:true,source:'SYNTHETIC_PREVIEW',property:queue.property,date,asOf:stamp,sync:{syncedAt:stamp},counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:0,inHouseGuests:0,occupiedUnits:0,availableUnits:0,bookedUnits:0,occupancyPct:0,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},housekeeping:[],rooms:[],arrivals:[],departures:[],inHouse:[]};
 // A fresh PMS-only Overview read can lack the work that the dedicated map still has.
 const partial=structuredClone(map);
 partial.rooms.find(room=>room.roomId==='room-2').units[0].state='UNKNOWN';
 await page.route('**/api/operations/staff-overview*',r=>r.fulfill({json:overviewFixture(date,stamp,{map:{state:'CURRENT',asOf:stamp,source:'Synthetic saved inventory',date,data:[],inventory:partial,readinessUnavailable:true}})}));
 let operationsReads=0;await page.route('**/api/integrations/cloudbeds/operations*',r=>{operationsReads++;return r.fulfill({json:queue})});
 await page.route('**/api/integrations/cloudbeds/today*',r=>r.fulfill({json:pms}));
 await page.route('**/api/housekeeping/room-map',r=>r.fulfill({json:{ok:true,propertyId:map.propertyId,date,asOf:stamp,current:true,rooms:[],units:[],inventory:map}}));
 const section=page.getByRole('region',{name:'House inventory map',exact:true});let original;
 for(const [name,url]of[['overview','/operations/overview'],['shift-details','/operations/staff-overview/handover'],['front-desk','/app'],['living-house','/operations/rooms'],['dedicated-map','/operations/rooms/map']]){
  operationsReads=0;await page.goto(url);if(name==='shift-details')await page.locator('summary').filter({hasText:/^Shift details$/}).click();await expect(section).toBeVisible();await expect(section.locator('[data-unit-id]')).toHaveCount(114);
  if(name==='front-desk')expect(operationsReads,'Map, inspection and existing exception controls share the original queue read').toBe(1);
  const rows=await section.locator('[data-unit-id]').evaluateAll(es=>es.map(e=>({id:e.getAttribute('data-unit-id'),state:e.getAttribute('data-state')})));if(!original)original=rows;else expect(rows).toEqual(original);
  await expect(section.locator('[data-room-id="room-7"] [data-unit-id]').nth(2)).toHaveAttribute('data-state','OCCUPIED');
  await expect(section.locator('[data-state="BLOCKED"]')).toHaveCount(map.rooms.flatMap(r=>r.units).filter(u=>u.cloudbedsBlock).length);
  for(const [room,index] of [['room-2',5],['room-18',0]]){
   const assigned=section.locator('[data-room-id="'+room+'"] [data-unit-id]').nth(index);
   await expect(assigned).toHaveAttribute('aria-label',/State unconfirmed · Do not enter · Do Not Disturb/);
   await expect(assigned.locator('svg')).toHaveCount(0);
   await expect(assigned).toContainText('Hold');
   await expect(section.locator('[data-room-id="'+room+'"]')).toContainText('Do Not Disturb');
  }
  for(const [state,line] of [['OCCUPIED','none'],['INCOMING','dashed']]){
   const icon=section.locator('[data-state="'+state+'"] svg').first();
   await expect(icon).toHaveCSS('color','rgb(57, 129, 94)');
   await expect(icon).toHaveCSS('border-bottom-style',line);
  }
  const volunteers=section.locator('[data-room-id="room-11"]');
  const floorTwoFigures=await section.locator(':is([data-room-id="room-10"],[data-room-id="room-11"],[data-room-id="room-12"]) h4 + div > span > :first-child').evaluateAll(figures=>figures.map(figure=>{
   const icon=figure.getBoundingClientRect();
   const card=figure.closest('article').getBoundingClientRect();
   const number=figure.nextElementSibling.getBoundingClientRect();
   return {size:icon.width,baseline:card.bottom-number.bottom};
  }));
  expect(floorTwoFigures).toHaveLength(20);
  for(const key of ['size','baseline']){
   const values=floorTwoFigures.map(figure=>figure[key]);
   expect(Math.max(...values)-Math.min(...values),key).toBeLessThan(1);
  }
  await expect(volunteers.getByText('Permanent volunteer places',{exact:true})).toHaveCount(0);
  expect(await volunteers.locator('svg').evaluateAll(figures=>figures.map(f=>getComputedStyle(f).color))).toEqual(Array(8).fill('rgb(57, 129, 94)'));
  expect(await volunteers.locator('[aria-hidden="true"] > span > span').allTextContents()).toEqual(['01','02','03','04','05','06','07','08']);
  for(const room of apapacho.rooms.filter(r=>r.kind==='PRIVATE')){
   const unit=section.locator('[data-room-id="'+room.id+'"] [data-unit-id]');
   await expect(unit).toHaveCount(1);await expect(unit.locator('svg')).toHaveCount(await unit.getAttribute('data-state')==='UNKNOWN'?0:2);
  }
  const mappedRooms=section.locator('[data-room-id]').filter({has:page.locator('[data-unit-id]')});
  await expect(mappedRooms.getByText(/Cloudbeds block|House OS hold|Inspected today|Vacant · readiness unknown|^Occupied/i)).toHaveCount(0);
  await expect(section.getByRole('img',{name:/Cloudbeds block/i}).first()).toBeVisible();
  await expect(section.locator('[data-room-id]')).toHaveCount(27);await expect(section.getByLabel('Map legend',{exact:true})).toHaveCount(1);await expect(section.locator('button,a,details,dialog,input,select,[tabindex],[title]')).toHaveCount(0);
  const legend=section.getByLabel('Map legend',{exact:true});
  await expect(legend.getByText(/Front Desk review/)).toHaveCount(0);
  const items=legend.locator(':scope > span');
  await expect(items).toHaveCount(6);
  await expect(section.locator('use[href$="#hollow"], [data-state="UNKNOWN"] svg')).toHaveCount(0);
  const columns=await legend.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
  const iconLefts=await items.locator('svg').evaluateAll(icons=>icons.map(icon=>icon.getBoundingClientRect().left));
  for(let i=columns;i<iconLefts.length;i++)expect(Math.abs(iconLefts[i]-iconLefts[i-columns])).toBeLessThan(1);
  expect(await section.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await section.screenshot({path:testInfo.outputPath(name+'-'+width+'.png'),style:'body * { visibility:hidden!important } [aria-label="House inventory map"], [aria-label="House inventory map"] * { visibility:visible!important }'});
  if(name==='front-desk')await section.locator('[data-room-id="room-2"]').screenshot({path:testInfo.outputPath('six-beds-'+width+'.png')});
  const crowded=await section.locator('[data-room-id]').evaluateAll(rooms=>rooms.flatMap(room=>{const figures=Array.from(room.querySelectorAll('[data-unit-id] svg use')).map(e=>e.getBoundingClientRect());return figures.some((a,i)=>figures.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2))?[room.getAttribute('data-room-id')]:[]}));
  expect(crowded,'Individual dotted figures must remain distinguishable within the actual page container').toEqual([]);
  await page.reload();if(name==='shift-details')await page.locator('summary').filter({hasText:/^Shift details$/}).click();await expect(volunteers.locator('svg')).toHaveCount(8);await expect(section.locator('[data-room-id="room-1"] [data-unit-id] svg')).toHaveCount(2);await expect(section.locator('[data-unit-id]')).toHaveCount(114);expect(await section.locator('[data-unit-id]').evaluateAll(es=>es.map(e=>({id:e.getAttribute('data-unit-id'),state:e.getAttribute('data-state')})))).toEqual(original);
 }
 await page.clock.setFixedTime(new Date(Date.parse(stamp)+300001));await page.reload();await expect(section.locator('[data-state="VACANT"]')).toHaveCount(0);await expect(section.locator('[data-state="INCOMING"]')).toHaveCount(0);await expect(section).toContainText('Current unit evidence is unconfirmed');await expect(section).toContainText('Last confirmed');await expect(section.locator('[data-room-id]')).toHaveCount(27);await expect(section.locator('[data-unit-id]')).toHaveCount(114);
});
