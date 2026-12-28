import {test,expect} from '@playwright/test';
const date='2026-12-01',at=date+'T20:00:00Z',property='8335835769864192';
function fixture(recordedHouse){
function move(i,patch={}){return{id:`FD-AUTO-MOVE-R${i}-100-${i+1}-${date}`,reservationID:'R'+i,category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic guest '+i,time:at,severity:'medium',detail:'Cloudbeds assignment moved from Room 02 Bed 1 to Room 04 Bed 2. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-2',location:'Room 02 · Bed '+(i+1),blockedUnitIds:['100-'+(i+1)],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',...patch};}
const historyCount=75;
const cases=Array.from({length:historyCount+5},(_,i)=>move(i,i<62?{commissioningDisposition:{schemaVersion:1,kind:'DEVELOPMENT_HISTORY',propertyId:property,sourceDate:date,cutoffDay:'2026-12-02',requestId:'11111111-1111-4111-8111-111111111111',actorUserId:'synthetic-owner',actor:'Synthetic Owner',recordedAt:at,reason:'Synthetic retained administrative history',originalCaseFingerprint:'a'.repeat(32),caseVersion:0,originalStatus:'OPEN',unitId:'100-'+(i+1),reservationID:'R'+i,sourceScope:`canonical:${property}:pms-today`,sourceRevision:20,sourceConfirmedAt:at,requirementIds:[],physicalReadiness:'UNCONFIRMED'}}:i>=historyCount?{followUpStatus:'DUE',followUpNote:'Real guest promise '+i}:{}));
cases.push(...Array.from({length:3},(_,i)=>move(100+i,{id:'genuine-'+i,category:'Request',detail:'Genuine guest follow-up '+i,severity:'high'})));
function arrival(id,guest,patch={}) {
 const reservationID='arrival-'+id;
 return {id,reservationID,category:'No-show',guest,detail:'Recorded arrival status needs review.',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',severity:'medium',time:at,guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED',
  noShow:{reservationID,detectionKind:'OVERDUE_NON_ARRIVAL',checkIn:'2026-10-19',checkOut:'2026-10-20',sourceStatus:'checked_out',lastObservedAt:'2026-10-21T11:00:00Z',nights:1,path:'ONE_NIGHT'},...patch};
}
cases.push(...Array.from({length:314},(_,i)=>arrival('archive-'+i,'Retained arrival '+i)));
const current=arrival('overdue','Current overdue guest');
cases.push({...current,noShow:{...current.noShow,checkIn:'2026-11-30',checkOut:'2026-12-03',sourceStatus:'confirmed',lastObservedAt:at}},
 arrival('follow-up','Guest still owed a response',{followUpStatus:'DUE',followUpNote:'Review the recorded guest request.'}));
const house={...recordedHouse,operatingDate:date,rooms:{},roomControls:{},guestCases:cases,audit:Array.from({length:550},(_,i)=>({id:'audit-'+i,time:at,type:'SYNTHETIC_HISTORY',actor:'Synthetic operator',record:'Retained operational record '+i}))};
const tools={scheduleAssignments:[],scheduleStatus:'DRAFT',people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[],standards:[],activitySchedules:[]};
const turnover=Array.from({length:30},(_,i)=>{
 const room=i===29?27:12+Math.floor(i/6),bed=room===27?null:(i%6)+1;
 return {id:`turnover-${date}-200-${i+1}`,kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'D'+i,roomID:'200-'+(i+1),roomName:room===27?'27 - El Mezcal':`Room ${room} Bed ${bed}`,houseRoomId:`room-${room}`,houseRoomNumber:room,bedNumber:bed,mappingConfidence:'EXACT_LABEL',dueAt:'14:00',priority:'STANDARD',workReleased:true,roomOccupied:false,roomBlocked:false,readinessReason:'DEPARTURE'};
});
const blockedDestination={moveId:'synthetic-destination',changedAt:at,reservationID:'DISTINCT-STAY',guestName:'Synthetic incoming guest',unitId:'301-1',label:'Room 07 Bed 1',houseRoomId:'room-7',assignmentConfirmed:true,occupancyKnown:true,sourceBlocked:true,mappingConfirmed:true,latestVacatedAt:null};
const queue={ok:true,property:{id:property,name:'Synthetic Apapacho'},date,asOf:at,sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:30,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover,arrivalReadiness:[],roomMoveDestinations:[blockedDestination],physicalBlocks:{status:'CURRENT',unitIds:[]}};
const work=Object.fromEntries(turnover.map(i=>[i.id,{status:'SUBMITTED',evidence:['Synthetic Cleaning submission'],updatedAt:at,updatedBy:'Synthetic Cleaning'}]));
const pms={ok:true,source:'cloudbeds',property:{id:property,name:'Synthetic Apapacho'},date,asOf:at,sync:{syncedAt:at,freshness:'LIVE'},counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:5,inHouseGuests:5,occupiedUnits:5,availableUnits:30,bookedUnits:5,configuredBedCapacity:35,liveRoomUnits:35,occupancyPct:5/35*100,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[],inHouse:Array.from({length:5},(_,i)=>({reservationID:'OCC-'+i,status:'checked_in',guestName:'Synthetic occupant '+i,guestCount:1,guestCountEstimated:false,occupiedUnits:1,assignedRooms:[{roomID:'300-'+i,roomName:'07 - bed '+(i+1)}],checkIn:date,checkOut:'2026-12-03'})),rooms:[],housekeeping:turnover.map(item=>({roomID:item.roomID,roomName:item.roomName,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT',roomCondition:'CLEAN'}))};

return {house,tools,work,pms,queue};
}

function guestCareSource(rows){
 return {ok:true,cases:rows,queue:rows.map(row=>({
  sourceRef:row.id,
  treatment:row.category==='Request'||row.followUpStatus==='DUE'||row.id==='overdue'?'ACTIVE':row.category==='No-show'?'RETAINED_NO_SHOW':row.commissioningDisposition?'COMMISSIONING_HISTORY':'ROOM_MOVE_HISTORY',
  reason:'Synthetic saved classification',
 }))};
}

async function expectFrontDeskWork(page,data){
 const care=page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});
 const actions=care;
 await expect(page.getByRole('heading',{name:'Open Guest Actions',exact:true})).toHaveCount(0);
 const expected=data.house.guestCases.filter(row=>row.followUpStatus==='DUE'||row.category==='Request'||row.id==='overdue');
 await expect(care.locator('[data-guest-case]')).toHaveCount(expected.length);
 await expect(actions).toContainText('10 OPEN');
 await expect(care).toHaveCSS('background-color','rgb(139, 70, 57)');
 const caseRow=care.locator('[data-guest-action-id]').first();
 await expect(caseRow).toHaveCSS('background-color','rgb(139, 70, 57)');
 await expect(caseRow.locator('small').last()).toHaveCSS('color','rgb(246, 243, 234)');
 await expect(care.getByRole('button',{name:'+ Guest complaint / request',exact:true})).toHaveCSS('background-color','rgb(139, 70, 57)');
 await expect(care.locator('xpath=preceding-sibling::*[1]').getByText('ACTION REQUIRED',{exact:true})).toBeVisible();
 await expect(actions.getByText(/^Retained arrival outcome follow-up/i)).toHaveCount(0);
 await expect(actions.getByText(/^Retained arrival \d+/)).toHaveCount(0);
 await expect(care).not.toContainText(/retained arrival outcome follow-ups|retained follow-up/i);
 await expect(care.locator('[data-guest-case^="archive-"]')).toHaveCount(0);
 for(const row of expected){
  await expect(care.locator(`[data-guest-case="${row.id}"]`)).toContainText(row.guest);
  await expect(actions.getByText(row.guest+' · ',{exact:false})).toBeVisible();
 }
 await expect(page.getByRole('heading',{name:'Room-move exceptions',exact:true})).toHaveCount(0);
 await expect(page.locator('#fd-room-move-reconciliation, [data-room-move-group], [data-room-move-history], [data-routine-room-moves]')).toHaveCount(0);
 await expect(page.getByText(/routine room-move records|Move history · \d+ original records/i)).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Destination bed exceptions',exact:true})).toHaveCount(0);
 await expect(page.getByRole('region',{name:/Room-move destination (source|exceptions)/})).toHaveCount(0);
 await expect(page.getByText('Room-move destination evidence is unconfirmed.',{exact:false})).toHaveCount(0);
 await expect(page.getByText('These retained exceptions do not confirm present occupancy or readiness.',{exact:false})).toHaveCount(0);
}

for(const width of [1280,1024,390])test(width===1024?'Inspection tickets keep the draft, exact bed and inspection checks on a tablet':'Front Desk shows active work and omits the historical room-move lists at '+width+'px',async({page,baseURL})=>{
 await page.setViewportSize({width,height:width===390?844:950});await page.clock.install({time:new Date(at)});await page.clock.setFixedTime(new Date(at));let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});expect(login.ok()).toBe(true);const token=login.headers()['set-cookie'].match(/houseos_session=([^;]+)/)[1];await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 let pmsUnavailable=false,operationsUnavailable=false;
 let pendingRefresh;
 const original=await page.request.get('/api/shared/house');expect(original.ok()).toBe(true);const data=fixture((await original.json()).state),before=JSON.stringify(data),writes=[],errors=[],reads=[];page.on('pageerror',error=>errors.push(error.message));await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',async route=>{const request=route.request(),url=new URL(request.url()),path=url.pathname;if(path.startsWith('/api/auth/')||path==='/api/housekeeping/changes')return route.continue();if(request.method()!=='GET'){writes.push(path);return route.fulfill({status:403,json:{error:'No operational writes in this fixture'}});}reads.push(url.pathname+url.search);let body,status=200;if(path==='/api/housekeeping/dorm')body={day:date,rooms:{},revision:0};else if(path.startsWith('/api/shared/')){const scope=path.split('/').pop();body={scope,revision:10,updatedAt:at,updatedBy:'Synthetic fixture',state:scope==='house'?data.house:scope.startsWith('housekeeping-')?data.work:scope==='tools'?data.tools:{}};}else if(path==='/api/guest-care')body=guestCareSource(data.house.guestCases);else if(path==='/api/integrations/cloudbeds/operations'){if(operationsUnavailable)return route.fulfill({status:503,json:{ok:false,error:'Synthetic unavailable operations queue'}});body=data.queue;}else if(path==='/api/integrations/cloudbeds/today'){if(pendingRefresh)await pendingRefresh;if(pmsUnavailable)return route.fulfill({status:503,json:{ok:false,error:'Synthetic PMS unavailable'}});body=data.pms;if(url.searchParams.get('houseCondition')==='1'){await new Promise(r=>setTimeout(r,500));body={...body,houseCondition:{condition:{state:'CURRENT',asOf:at,source:'Synthetic saved controls',data:{condition:'STABLE',dataHealth:'COMPLETE',tone:'CLEAR',reason:'Synthetic',controls:{pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:30,atRisk:0,inspectionDue:30},blockedBeds:0}}},priorities:{state:'UNAVAILABLE',asOf:null,source:'Synthetic',data:null}}};}}else{status=503;body={error:'Synthetic optional source unavailable'};}return route.fulfill({status,json:body});});
 if(width===1024){
  const item=data.queue.turnover[0],requests=[],audits=[];
  await page.route('**/api/shared/house',route=>{
   if(route.request().method()!=='PUT')return route.fallback();
   audits.push(route.request().postData());
   return route.fulfill({json:{ok:true,scope:'house',revision:11,state:data.house,updatedAt:at}});
  });
  const ticket={sourceWorkId:item.id,defectImpact:'NON_BLOCKING',id:'maint-turnover-abc12345',title:'Turnover defect · Test bed',area:'Test bed',severity:'NORMAL',status:'OPEN',detail:'Mirror needs replacement',problemClass:'COSMETIC',owner:'Maintenance',evidence:[],due:'',reportedAt:at};
  await page.route('**/api/housekeeping/defect',route=>{
   requests.push(route.request().postDataJSON());
   if(requests.length===1)return route.fulfill({status:409,json:{error:'Review and retry'}});
   data.tools.maintenanceTickets=[ticket];
   return route.fulfill({json:{ok:true,ticket}});
  });
  await page.goto('/app');
  const check=page.getByTestId('turnover-check-'+item.id+'-CORRECT_BED');
  await check.check({timeout:30000});
  await page.getByTestId('dorm-bed-'+item.id).click();
  const editor=page.getByRole('form',{name:'Report maintenance'});
  await page.getByRole('button',{name:'Report maintenance · Room unavailable'}).click();
  await expect(page.getByRole('dialog',{name:/Report maintenance for/})).toBeInViewport();
  await expect(editor.getByRole('button',{name:'Save maintenance ticket'})).toBeInViewport();
  await expect(editor.locator('option')).toHaveCount(7);
  await editor.getByRole('button',{name:'Cancel'}).click();
  await page.getByRole('button',{name:'Report maintenance · Room usable'}).click();
  await expect(editor.locator('option')).toHaveCount(2);
  const description=editor.getByRole('textbox'),save=editor.getByRole('button',{name:'Save maintenance ticket'});
  await expect(save).toBeDisabled();
  await description.fill(ticket.detail);
  operationsUnavailable=true;
  await page.clock.fastForward(61000);
  await expect(editor.getByRole('alert')).toContainText('Saving paused');
  await expect(save).toBeDisabled();
  await expect(description).toHaveValue(ticket.detail);
  operationsUnavailable=false;
  await page.clock.fastForward(3100);
  await expect(save).toBeEnabled();
  await save.click();await expect(editor.getByRole('alert')).toContainText('Review and retry');
  await expect(description).toHaveValue(ticket.detail);
  await save.click();
  const link=page.getByRole('link',{name:'Open ticket #abc12345'});
  await expect(link).toHaveAttribute('href','/tools/maintenance#repair-'+ticket.id);
  expect(requests).toHaveLength(2);expect(requests[0]).toEqual(requests[1]);
  expect(requests[1]).toMatchObject({workId:item.id,expectedSourceRef:item.requirementSourceRef||item.id,impact:'NON_BLOCKING',problemClass:'COSMETIC',detail:ticket.detail});
  await expect(check).toBeChecked();
  await expect.poll(()=>audits.length).toBe(1);
  expect(audits[0]).toContain('TURNOVER_DEFECT');expect(audits[0]).toContain(ticket.id);
  const usableHref=await link.getAttribute('href');
  // A second report on another bed cannot overwrite the first ticket.
  const second=data.queue.turnover[1];
  await page.getByTestId('dorm-bed-'+second.id).click();
  await page.getByRole('button',{name:'Report maintenance · Room unavailable'}).click();
  await expect(editor).toContainText(second.roomName);
  await editor.getByRole('combobox').selectOption('SANITATION');
  await description.fill('Mattress needs deep cleaning');
  // A refresh removes this bed while the operator is typing. Do not lose
  // the dialog, or send a draft to the next bed occupying its row.
  const snapshot=data.queue.turnover;
  data.queue.turnover=snapshot.filter(bed=>bed.id!==second.id);
  data.queue.counts.turnoverItems=data.queue.turnover.length;
  await page.clock.fastForward(61000);
  await expect(editor.getByRole('alert')).toContainText('Saving paused');
  await expect(description).toHaveValue('Mattress needs deep cleaning');
  await expect(save).toBeDisabled();
  expect(requests).toHaveLength(2);
  data.queue.turnover=snapshot;
  data.queue.counts.turnoverItems=snapshot.length;
  await page.clock.fastForward(61000);
  await expect(save).toBeEnabled();
  await expect(description).toHaveValue('Mattress needs deep cleaning');
  const stop={...ticket,sourceWorkId:second.id,defectImpact:'BLOCKING',problemClass:'SANITATION',id:'maint-turnover-def56789',title:'Turnover defect · '+second.roomName,detail:'Mattress needs deep cleaning',severity:'CRITICAL'};
  await page.route('**/api/housekeeping/defect',route=>{
   expect(route.request().postDataJSON()).toMatchObject({workId:second.id,impact:'BLOCKING',detail:stop.detail,problemClass:'SANITATION'});
   data.tools.maintenanceTickets.push(stop);
   return route.fulfill({json:{ok:true,ticket:stop}});
  });
  await save.click();
  const blockedLink=page.getByRole('link',{name:'Open ticket #def56789'});
  await expect(blockedLink).toBeVisible();
  await expect(page.getByTestId('dorm-bed-'+second.id)).toContainText('Maintenance hold');
  await expect(page.getByText('Inspect beds 1, 3, 4, 5, 6',{exact:true})).toBeVisible();
  await expect(page.getByTestId('turnover-verify-'+item.id)).toHaveText('Verify 5 beds');
  await expect(page.getByTestId('turnover-verify-'+item.id)).toBeDisabled();
  await expect.poll(()=>audits.length).toBe(2);
  await page.goto(usableHref);
  await expect(page.locator('#repair-'+stop.id)).toContainText(stop.detail);
  await expect(page.locator('#repair-'+ticket.id)).toContainText(ticket.detail);
  await page.reload();await expect(page.locator('#repair-'+ticket.id)).toContainText('Ticket #abc12345');
  expect(writes).toEqual([]);expect(errors).toEqual([]);
  return;
 }
 await page.goto('/app');const first=page.getByTestId('turnover-check-'+data.queue.turnover[0].id+'-CORRECT_BED');await expect(first).toBeEnabled({timeout:30000});await expect(page.locator('[data-testid^="inspection-summary-"]')).toHaveCount(6);
 await expect(page.locator('[data-testid^="dorm-bed-"]')).toHaveCount(6);
 await expect(page.getByText('Inspect beds 1, 2, 3, 4, 5, 6',{exact:true})).toBeVisible();
 await expect(page.locator('input[data-testid^="turnover-check-"]')).toHaveCount(28);await expect(page.getByLabel('Area underneath this bed clean')).toBeVisible();await expect(page.getByLabel('Floor swept, mopped and dry')).toBeVisible();await expect(page.locator('[data-guest-case]')).toHaveCount(10);const care=page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});await expect(care).toContainText('10 OPEN');expect(reads.filter(r=>r.includes('houseCondition=1'))).toHaveLength(1);await expect(page.locator('[data-overview-section="condition"]')).toBeVisible();await page.screenshot({path:'.isolated/black-card-'+width+'.png',fullPage:true});
 const grid=page.locator('.fd-grid311');
 const verification=grid.locator('.fd-verification311');
 // Match the iPad's full-width view. With the sidebar open, available space governs stacking.
 const collapse=page.getByRole('button',{name:'Collapse navigation',exact:true});
 if(await collapse.isVisible())await collapse.click();
 const viewports=width===390 ? [{width:390,height:844}] : [
  {width:744,height:1133}, {width:820,height:1180}, {width:960,height:1280},
  {width:1024,height:1366}, {width:1920,height:1080}, {width:1280,height:950},
 ];
 for(const viewport of viewports){
  await page.setViewportSize(viewport);
  const context=grid.locator('.card').filter({has:page.getByRole('heading',{name:/^Today . context$/i})});
  const arrivalBox=await context.locator('div').filter({has:page.locator('span',{hasText:/^Arrivals$/})}).last().boundingBox();
  const departureBox=await context.locator('div').filter({has:page.locator('span',{hasText:/^Departures$/})}).last().boundingBox();
  expect(Math.abs(arrivalBox.y-departureBox.y)).toBeLessThan(1);
  expect(departureBox.x).toBeGreaterThanOrEqual(arrivalBox.x+arrivalBox.width-1);
  await expect(context.getByText('Turnover units',{exact:true})).toHaveCount(0);
  const bounds=await grid.boundingBox();
  const header=grid.locator('[data-frontdesk-today]');
  await expect(header.locator('[data-financial-access="NOT_LOADED"]')).toHaveCount(2);
  await expect(header.locator('[data-financial-access="AUTHORIZED"]')).toHaveCount(0);
  const cards=await header.locator(':scope > .card').evaluateAll(nodes=>nodes.map(el=>{
   const {x,y,width,height}=el.getBoundingClientRect();
   return {x,y,width,height,overflow:el.scrollWidth-el.clientWidth};
  }));
  expect(cards).toHaveLength(3);
  const [condition,today,calendar]=cards;
  if(viewport.width===390){
   expect(today.y).toBeGreaterThan(condition.y);
   expect(calendar.y).toBeGreaterThan(today.y);
  }else if(viewport.width<=1366){
   for(const [i,span] of [5,4,3].entries()){
    expect(cards[i].y).toBe(condition.y);
    expect(cards[i].height).toBe(condition.height);
    expect(Math.abs(cards[i].width-((bounds.width+8)*span/12-8))).toBeLessThan(1);
    expect(cards[i].overflow).toBeLessThanOrEqual(1);
   }
   expect(condition.x).toBeLessThan(today.x);
   expect(today.x).toBeLessThan(calendar.x);
  }
  for(const card of [care,verification]){
   const box=await card.boundingBox();
   expect(Math.abs(box.x-bounds.x)).toBeLessThan(1);
   expect(Math.abs(box.width-bounds.width)).toBeLessThan(1);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width+1);
 }
 const programming=grid.locator('section').filter({has:page.getByRole('heading',{name:/house programming|no published activity or event today/i})});
 const refreshing=grid.getByRole('status').filter({hasText:/Refreshing live house context/});
 await expect(refreshing).toHaveCount(0);
 const programmingTop=()=>programming.evaluate(el=>el.getBoundingClientRect().top+window.scrollY);
 const beforeRefresh=await programmingTop();
 let finishRefresh;
 pendingRefresh=new Promise(resolve=>{finishRefresh=resolve});
 try {
  await page.clock.fastForward(60001);
  await expect(refreshing).toHaveCount(1);
  expect(Math.abs(await programmingTop()-beforeRefresh)).toBeLessThan(1);
 } finally {
  finishRefresh();
  pendingRefresh=undefined;
 }
 await expect(refreshing).toHaveCount(0);
 expect(Math.abs(await programmingTop()-beforeRefresh)).toBeLessThan(1);
 await first.check();
 await page.getByTestId('dorm-bed-'+data.queue.turnover[1].id).click();
 await page.getByRole('button',{name:'Set aside for later'}).click();
 await expect(page.getByText('Inspect beds 1, 3, 4, 5, 6',{exact:true})).toBeVisible();
 await expect(first).toBeChecked();
 const next=page.getByTestId('inspection-summary-'+data.queue.turnover[6].id);await next.focus();await next.press('Enter');await expect(first).toHaveCount(0);await expect(page.getByTestId('turnover-check-'+data.queue.turnover[6].id+'-CORRECT_BED')).not.toBeChecked();const again=page.getByTestId('inspection-summary-'+data.queue.turnover[0].id);await again.focus();await again.press('Enter');await expect(first).toBeChecked();
 // Keep the 28-bed and 12-room check dorm exercise above and test a private room independently.
 const privateId=data.queue.turnover[29].id;
 const privateSummary=page.getByTestId('inspection-summary-'+privateId);
 await privateSummary.focus();await privateSummary.press('Enter');
 const panel=page.getByTestId('turnover-acceptance-'+privateId);
 await expect(panel.locator('input[type="checkbox"]')).toHaveCount(55);
 await expect(privateSummary).toContainText('0/55 checks');
 await panel.getByLabel('Entire shower dry',{exact:false}).check();
 await expect(panel.locator('summary').filter({hasText:'Bathroom'})).toContainText('1/23 checks');
 await panel.locator('summary').filter({hasText:'Bedroom'}).click();
 await panel.getByLabel('Pillowcases clean and fresh').check();
 await expect(panel.locator('summary').filter({hasText:'Bedroom'})).toContainText('1/32 checks');
 await expect(privateSummary).toContainText('2/55 checks');
 await expect(page.getByTestId('turnover-verify-'+privateId)).toBeDisabled();
 await again.focus();await again.press('Enter');await expect(first).toBeChecked();
 expect(data.queue.roomMoveDestinations).toEqual([expect.objectContaining({unitId:'301-1',sourceBlocked:true})]);
 expect(data.house.guestCases).toHaveLength(399);
 await expectFrontDeskWork(page,data);
 await page.reload();
 await expect(first).toBeEnabled();
 await expect(first).not.toBeChecked();
 await expectFrontDeskWork(page,data);
 const currentCard=care.locator('[data-guest-case="overdue"]');
 await expect(currentCard).toContainText('Current arrival concern');
 pmsUnavailable=true;operationsUnavailable=true;
 await page.reload();
 await expect(currentCard).toContainText('Current arrival status uncertain');
 await expect(page.locator('.fd-verification311')).toContainText('Inspection queue unavailable');
 await expectFrontDeskWork(page,data);
 const archiveLink=page.locator('.fd-guest-care311').getByRole('link',{name:/Open Guest Care/i});
 await expect(archiveLink).toHaveAttribute('href','/operations/guest-care');
 await archiveLink.click();
 const history=page.getByRole('button',{name:'History (75)',exact:true});
 await history.click();
 await expect(page.getByRole('heading',{name:'Move / resolved history',exact:true})).toBeVisible();
 await expect(page.getByText('Synthetic guest 0 · ',{exact:false}).first()).toBeVisible();
 const ownerReview=page.getByRole('button',{name:'Review historical physical holds',exact:true});
 await expect(ownerReview).toBeVisible();
 const retained=page.getByRole('button',{name:'Retained arrival follow-up (314)',exact:true});
 await retained.click();
 const archived=page.locator('.guest-row').filter({has:page.getByText('Retained arrival 313 · Overdue arrival — review required',{exact:true})});
 const review=archived.getByRole('button',{name:'Review arrival outcomes'});
 await review.click();
 const dialog=page.getByRole('dialog',{name:'Review arrival follow-up'});
 await expect(dialog.getByRole('heading',{name:'Retained arrival 313'})).toBeVisible();
 await expect(dialog.getByRole('button',{name:'Submit arrival review'})).toBeEnabled();
 await dialog.getByRole('button',{name:'Cancel'}).click();
 await page.reload();await retained.click();await expect(review).toBeVisible();
 expect(writes).toEqual([]);expect(errors).toEqual([]);expect(JSON.stringify(data)).toBe(before);
});
