import {test,expect} from '@playwright/test';
const date='2026-12-01',at=date+'T20:00:00Z',property='8335835769864192';
function fixture(recordedHouse){
function move(i,patch={}){return{id:`FD-AUTO-MOVE-R${i}-100-${i+1}-${date}`,reservationID:'R'+i,category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic guest '+i,time:at,severity:'medium',detail:'Cloudbeds assignment moved from Room 02 Bed 1 to Room 04 Bed 2. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-2',location:'Room 02 · Bed '+(i+1),blockedUnitIds:['100-'+(i+1)],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',...patch};}
const historyCount=75;
const cases=Array.from({length:historyCount+5},(_,i)=>move(i,i<62?{commissioningDisposition:{schemaVersion:1,kind:'DEVELOPMENT_HISTORY',propertyId:property,sourceDate:date,cutoffDay:'2026-12-02',requestId:'11111111-1111-4111-8111-111111111111',actorUserId:'synthetic-owner',actor:'Synthetic Owner',recordedAt:at,reason:'Synthetic retained administrative history',originalCaseFingerprint:'a'.repeat(32),caseVersion:0,originalStatus:'OPEN',unitId:'100-'+(i+1),reservationID:'R'+i,sourceScope:`canonical:${property}:pms-today`,sourceRevision:20,sourceConfirmedAt:at,requirementIds:[],physicalReadiness:'UNCONFIRMED'}}:i>=historyCount?{followUpStatus:'DUE',followUpNote:'Real guest promise '+i}:{}));
cases.push(...Array.from({length:3},(_,i)=>move(100+i,{id:'genuine-'+i,category:'Request',detail:'Genuine guest follow-up '+i,severity:'high'})));
const house={...recordedHouse,operatingDate:date,rooms:{},roomControls:{},guestCases:cases,audit:Array.from({length:550},(_,i)=>({id:'audit-'+i,time:at,type:'SYNTHETIC_HISTORY',actor:'Synthetic operator',record:'Retained operational record '+i}))};
const tools={scheduleAssignments:[],scheduleStatus:'DRAFT',people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[],standards:[],activitySchedules:[]};
const turnover=Array.from({length:30},(_,i)=>({id:`turnover-${date}-200-${i+1}`,kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'D'+i,roomID:'200-'+(i+1),roomName:'Room 03 Bed '+(i+1),houseRoomId:'room-3',houseRoomNumber:3,bedNumber:i+1,mappingConfidence:'EXACT_LABEL',dueAt:'14:00',priority:'STANDARD',workReleased:true,roomOccupied:false,roomBlocked:false,readinessReason:'DEPARTURE'}));
const blockedDestination={moveId:'synthetic-destination',changedAt:at,reservationID:'DISTINCT-STAY',guestName:'Synthetic incoming guest',unitId:'301-1',label:'Room 07 Bed 1',houseRoomId:'room-7',assignmentConfirmed:true,occupancyKnown:true,sourceBlocked:true,mappingConfirmed:true,latestVacatedAt:null};
const queue={ok:true,property:{id:property,name:'Synthetic Apapacho'},date,asOf:at,sourceFreshness:'LIVE',housekeepingAvailable:true,counts:{turnoverItems:30,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover,arrivalReadiness:[],roomMoveDestinations:[blockedDestination],physicalBlocks:{status:'CURRENT',unitIds:[]}};
const work=Object.fromEntries(turnover.map(i=>[i.id,{status:'SUBMITTED',evidence:['Synthetic Cleaning submission'],updatedAt:at,updatedBy:'Synthetic Cleaning'}]));
const pms={ok:true,source:'cloudbeds',property:{id:property,name:'Synthetic Apapacho'},date,asOf:at,sync:{syncedAt:at,freshness:'LIVE'},counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:5,inHouseGuests:5,occupiedUnits:5,availableUnits:30,bookedUnits:5,configuredBedCapacity:35,liveRoomUnits:35,occupancyPct:5/35*100,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[],inHouse:Array.from({length:5},(_,i)=>({reservationID:'OCC-'+i,status:'checked_in',guestName:'Synthetic occupant '+i,guestCount:1,guestCountEstimated:false,occupiedUnits:1,assignedRooms:[{roomID:'300-'+i,roomName:'07 - bed '+(i+1)}],checkIn:date,checkOut:'2026-12-03'})),rooms:[],housekeeping:turnover.map(item=>({roomID:item.roomID,roomName:item.roomName,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT',roomCondition:'CLEAN'}))};

return {house,tools,work,pms,queue};
}

function guestCareSource(rows){
 return {ok:true,cases:rows,queue:rows.map(row=>({
  sourceRef:row.id,
  treatment:row.category==='Request'||row.followUpStatus==='DUE'?'ACTIVE':row.commissioningDisposition?'COMMISSIONING_HISTORY':'ROOM_MOVE_HISTORY',
  reason:'Synthetic saved classification',
 }))};
}

async function expectFrontDeskWork(page,data){
 const care=page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});
 const actions=page.locator('section').filter({has:page.getByRole('heading',{name:'Open Guest Actions',exact:true})});
 const expected=data.house.guestCases.filter(row=>row.followUpStatus==='DUE'||row.category==='Request');
 await expect(care.locator('[data-guest-case]')).toHaveCount(expected.length);
 await expect(actions).toContainText('8 OPEN');
 for(const row of expected){
  await expect(care.locator(`[data-guest-case="${row.id}"]`)).toContainText(row.guest);
  await expect(actions.getByText(row.guest+' · ',{exact:false})).toBeVisible();
 }
 await expect(page.getByRole('heading',{name:'Room-move exceptions',exact:true})).toHaveCount(0);
 await expect(page.locator('#fd-room-move-reconciliation, [data-room-move-group], [data-room-move-history], [data-routine-room-moves]')).toHaveCount(0);
 await expect(page.getByText(/routine room-move records|Move history · \d+ original records/i)).toHaveCount(0);
 const destination=page.getByRole('region',{name:'Room-move destination exceptions',exact:true});
 await expect(destination).toContainText('An independent destination hold remains.');
 await expect(destination.getByRole('link',{name:'Open current bed work'})).toHaveAttribute('href','/operations/housekeeping');
}

for(const width of [1280,390])test('Front Desk shows active work and omits the historical room-move lists at '+width+'px',async({page,baseURL})=>{
 await page.setViewportSize({width,height:width===390?844:950});await page.clock.setFixedTime(new Date(at));let login=await page.request.post('/api/auth/bootstrap',{data:{displayName:'E2E Owner',pin:'2468'}});if(login.status()===409)login=await page.request.post('/api/auth/login',{data:{userCode:'01',pin:'2468'}});expect(login.ok()).toBe(true);const token=login.headers()['set-cookie'].match(/houseos_session=([^;]+)/)[1];await page.context().addCookies([{name:'houseos_session',value:token,url:baseURL,httpOnly:true,sameSite:'Lax'}]);
 const original=await page.request.get('/api/shared/house');expect(original.ok()).toBe(true);const data=fixture((await original.json()).state),before=JSON.stringify(data),writes=[],errors=[],reads=[];page.on('pageerror',error=>errors.push(error.message));await page.route('https://**/*',r=>r.abort());await page.route('**/api/**',async route=>{const request=route.request(),url=new URL(request.url()),path=url.pathname;if(path.startsWith('/api/auth/')||path==='/api/housekeeping/changes')return route.continue();if(request.method()!=='GET'){writes.push(path);return route.fulfill({status:403,json:{error:'No operational writes in this fixture'}});}reads.push(url.pathname+url.search);let body,status=200;if(path.startsWith('/api/shared/')){const scope=path.split('/').pop();body={scope,revision:10,updatedAt:at,updatedBy:'Synthetic fixture',state:scope==='house'?data.house:scope.startsWith('housekeeping-')?data.work:scope==='tools'?data.tools:{}};}else if(path==='/api/guest-care')body=guestCareSource(data.house.guestCases);else if(path==='/api/integrations/cloudbeds/operations')body=data.queue;else if(path==='/api/integrations/cloudbeds/today'){body=data.pms;if(url.searchParams.get('houseCondition')==='1'){await new Promise(r=>setTimeout(r,500));body={...body,houseCondition:{condition:{state:'CURRENT',asOf:at,source:'Synthetic saved controls',data:{condition:'STABLE',dataHealth:'COMPLETE',tone:'CLEAR',reason:'Synthetic',controls:{pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:30,atRisk:0,inspectionDue:30},blockedBeds:0}}},priorities:{state:'UNAVAILABLE',asOf:null,source:'Synthetic',data:null}}};}}else{status=503;body={error:'Synthetic optional source unavailable'};}return route.fulfill({status,json:body});});
 await page.goto('/app');const first=page.getByTestId('turnover-check-'+data.queue.turnover[0].id+'-CORRECT_BED');await expect(first).toBeEnabled({timeout:30000});await expect(page.locator('[data-testid^="inspection-summary-"]')).toHaveCount(30);await expect(page.locator('input[data-testid^="turnover-check-"]')).toHaveCount(12);await expect(page.locator('[data-guest-case]')).toHaveCount(8);const care=page.locator('.fd-guest-care311').filter({has:page.getByRole('heading',{name:'Guest care',exact:true})});await expect(care).toContainText('8 CASES NEEDING ATTENTION');expect(reads.filter(r=>r.includes('houseCondition=1'))).toHaveLength(1);await expect(page.locator('[data-overview-section="condition"]')).toBeVisible();await page.screenshot({path:'.isolated/black-card-'+width+'.png',fullPage:true});
 const grid=page.locator('.fd-grid311'),gridBox=await grid.boundingBox(),careBox=await care.boundingBox();expect(careBox.width).toBeGreaterThan(width===390?gridBox.width-2:gridBox.width*.4);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
 await first.check();const next=page.getByTestId('inspection-summary-'+data.queue.turnover[1].id);await next.focus();await next.press('Enter');await expect(first).toHaveCount(0);await expect(page.getByTestId('turnover-check-'+data.queue.turnover[1].id+'-CORRECT_BED')).not.toBeChecked();const again=page.getByTestId('inspection-summary-'+data.queue.turnover[0].id);await again.focus();await again.press('Enter');await expect(first).toBeChecked();
 expect(data.house.guestCases).toHaveLength(83);
 await expectFrontDeskWork(page,data);
 await page.reload();
 await expect(first).toBeEnabled();
 await expect(first).not.toBeChecked();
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
 expect(writes).toEqual([]);expect(errors).toEqual([]);expect(JSON.stringify(data)).toBe(before);
});
