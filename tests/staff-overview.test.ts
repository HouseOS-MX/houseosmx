import {TURNOVER_ACCEPTANCE_CRITERIA,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import {CanonicalBirthdayCoverage} from '@/components/CanonicalBirthdayCoverage';
import {retainOverviewDisplay} from '@/domain/overview-display-continuity';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import {roomMoveCaseSafetyKey} from '@/domain/room-move-physical-reconciliation';
import {historicalCase,disposition} from './helpers/commissioning-room-move-fixture';
import {measureHouseControl} from '@/domain/house-control';
import {overviewAccommodation} from './helpers/overview-accommodation-fixture';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {rolePermissions,positions,type AccessProfile,type Position} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {staffOverviewAccess,STAFF_OVERVIEW_PATH} from '@/domain/staff-overview';
import {staffSourceFixture,staffDate,staffInstant,staffProperty,PRIVATE_MARKER} from './helpers/staff-overview-fixture';
const mocks=vi.hoisted(()=>({docs:new Map<string,unknown>(),canonical:new Map<string,unknown>(),model:null as unknown,houseRead:false,fail:false,failScopes:new Set<string>(),auth:null as unknown,afterAuth:null as unknown,authCalls:0,domains:[] as string[],fieldReads:[] as Array<{scope:string;fields:readonly string[]}>,renderPermissions:'ALL' as AccessProfile['permissions']}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:vi.fn(async(scope:string)=>mocks.docs.has(scope)?{state:mocks.docs.get(scope)}:null),getSharedDocument:vi.fn(async(scope:string)=>{mocks.houseRead=true;if(mocks.fail||mocks.failScopes.has(scope))throw Error(PRIVATE_MARKER);return mocks.docs.has(scope)?{scope,state:mocks.docs.get(scope),revision:3,updatedAt:staffInstant,updatedBy:'Synthetic'}:null}),readSharedDocumentFields:vi.fn(async(scope:string,fields:readonly string[])=>{mocks.houseRead=true;mocks.fieldReads.push({scope,fields});if(mocks.fail||mocks.failScopes.has(scope))throw Error(PRIVATE_MARKER);const cached=mocks.canonical.get(scope.split(':').slice(2).join(':')) as {data:unknown;sync:{syncedAt:string}}|undefined,state=mocks.docs.get(scope)??(cached?{schemaVersion:1,data:cached.data,syncedAt:cached.sync.syncedAt}:undefined);return state?{scope,state:Object.fromEntries(fields.map(field=>[field,field.split('.').reduce<unknown>((value,key)=>(value as Record<string,unknown>|null)?.[key],state)??null])),revision:3,updatedAt:staffInstant,updatedBy:'Synthetic'}:null})}));
const readActive=vi.hoisted(()=>vi.fn(async()=>[]));
vi.mock('@/server/binding-store',async original=>({...await original<typeof import('@/server/binding-store')>(),readDashboardCandidates:()=>readActive(),listAllRequirements:readActive}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:vi.fn(async(domains:string[])=>{mocks.domains.push(...domains);return new Map(domains.filter(d=>mocks.canonical.has(d)).map(d=>[d,mocks.canonical.get(d)]))})}));
vi.mock('@/server/cloudbeds-sync',async original=>({...await original<typeof import('@/server/cloudbeds-sync')>(),getCanonicalCloudbedsToday:vi.fn(async()=>{mocks.domains.push('pms-today');return mocks.canonical.get('pms-today')})}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:vi.fn(async()=>({assignments:{},moves:[]}))}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:vi.fn(async()=>({current:[],retainedRequirements:[],sourceEstablished:true}))}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({mexicoOperatingDate:()=>staffDate,readDailyBriefSnapshot:vi.fn(async(date:string)=>{const v=structuredClone(staffSourceFixture().today);v.date=date;return {date,data:{today:v},generatedAt:staffInstant}})}));
vi.mock('@/server/cloudbeds-dob-snapshot',async original=>({...await original<typeof import('@/server/cloudbeds-dob-snapshot')>(),DOB_REFRESH_MS:600_000,readCloudbedsDobSnapshot:vi.fn(async()=>dobFixture())}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:vi.fn(async()=>({latest:{rating:9.2,scale:10,reviewCount:500,observedDate:'2026-10-26'},previous:{reviewCount:490,observedDate:'2026-10-19'},freshness:'CURRENT'}))}));
vi.mock('@/server/three-s-read',async()=>{const {projectStaffGuestSignals}=await import('@/domain/staff-guest-signals');return {getThreeSOverview:vi.fn(async()=>mocks.model),readStaffGuestSignals:vi.fn(async(details=false)=>{const m=mocks.model as import('@/server/three-s-read').ThreeSOverview;if(m.propertyId!==staffProperty)throw Error('Wrong property');return projectStaffGuestSignals(m.signals.map(s=>({...s,responsibleFunction:(s.metrics_json?.manual as {responsibleFunction?:string}|undefined)?.responsibleFunction})),m.standards,details)})}});
vi.mock('@/server/data-access',()=>({authorizeDataAccess:vi.fn(async()=>{mocks.authCalls++;return mocks.authCalls>1&&mocks.afterAuth?mocks.afterAuth:mocks.auth})}));
import {loadStaffOverview} from '@/server/staff-overview';
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {readCanonicalDataMany} from '@/server/canonical-data';
import {dobGuest,dobSnapshot,dobToday} from './fixtures/dob-population';
import {GET} from '@/app/api/operations/staff-overview/route';
import {getThreeSOverview,readStaffGuestSignals} from '@/server/three-s-read';
import {readHostelworldReputation} from '@/server/hostelworld-reputation';
import {approvedSignalFixture,allFourSignalFixture,SIGNAL_PRIVATE} from './helpers/staff-guest-signals-fixture';
import {projectGuestSignals} from '@/domain/guest-experience-pulse';
import {listAllRequirements} from '@/server/binding-store';
import {getCanonicalCloudbedsToday} from '@/server/cloudbeds-sync';
import {readCloudbedsDobSnapshot,type CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import type {StoredUser} from '@/server/house-store';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {HouseConditionCard} from '@/components/HouseConditionCard';
import {OverviewOperationalSurface} from '@/components/OverviewOperationalSurface';
import {apapacho} from '@/config/properties/apapacho';
import {operatingDateFor} from '@/domain/operating-day';
import controlStyles from '@/components/HouseControlInstrument.module.css';
import {getSharedDocument} from '@/server/house-store';
import {TurnoverProgressCard} from '@/components/TurnoverProgressCard';
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:mocks.renderPermissions,properties:['8335835769864192']},verification:'AUTHENTICATED',user:{id:'synthetic-owner',role:'Owner'}})}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=>React.createElement('a',props,children)}));
export const profileFor=(role:Position):AccessProfile=>({id:'synthetic-profile',label:'Synthetic',mode:'ROLE',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:[staffProperty]});
it.each(['house','staff','frontdesk'] as const)('%s separates retired commissioning context from current controls without changing readiness or history',async surface=>{
 const house=mocks.docs.get('house') as any,tools=mocks.docs.get('tools') as any,pms=(mocks.canonical.get('pms-today') as any).data;
 house.guestCases=[historicalCase({roomId:'room-24',commissioningDisposition:disposition({cutoffDay:'2026-10-20',recordedAt:'2026-10-26T16:00:00Z',sourceConfirmedAt:'2026-10-26T15:59:00Z'})})];house.eventPreflight={};pms.housekeeping[0].roomID='123-4';pms.housekeeping[0].roomCondition='clean';pms.departures=[];pms.arrivals=[];tools.maintenanceTickets=[{id:'synthetic-urgent-repair',severity:'URGENT',status:'DIAGNOSING'},{id:'archived-terrace',severity:'URGENT',status:'ASSIGNED',ownerClosure:{at:'2026-12-07T18:00:00Z',userId:'owner',name:'Owner'}}];
 const options=surface==='frontdesk'?{conditionOnly:true}:{surface},before=JSON.stringify([...mocks.docs]),v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),options),controls=v.condition.data!.controls!;
 expect(controls.commissioningHistoryBeds).toBe(1);expect(controls.unconfirmedBeds).toBeUndefined();expect(controls.blockedBeds).toBe(0);expect(controls.maintenance).toEqual({active:1,critical:0});expect(measureHouseControl(controls).checks.find(c=>c.id==='bed-truth')?.level).toBe('CLEAR');if(surface!=='frontdesk')expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false);expect(JSON.stringify([...mocks.docs])).toBe(before);expect(fetch).not.toHaveBeenCalled();
 house.guestCases.push({...house.guestCases[0],id:`FD-AUTO-MOVE-RNEW-123-4-${staffDate}`,reservationID:'RNEW',commissioningDisposition:undefined});
 const current=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),options);expect(current.condition.data?.controls?.blockedBeds).toBe(1);expect(measureHouseControl(current.condition.data!.controls!).checks.find(c=>c.id==='bed-truth')?.level).toBe('CLEAR');
});
it.each(['house','staff'] as const)('%s scopes physical room-move reconciliation to current work without closing Guest recovery or inventing READY',async surface=>{
 const source=(mocks.canonical.get('pms-today') as any).data,house=mocks.docs.get('house') as any,unit='123-3',workId=`turnover-${staffDate}-${unit}`;
 source.housekeeping[0].roomID=unit;source.departures[0].assignedRooms[0].roomID=unit;
 const row={id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-10-25',reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',severity:'medium',status:'OPEN',roomId:'room-24',blockedUnitIds:[unit],guestOutcome:'UNKNOWN'} as any;house.guestCases=[row];
 const record={status:'VERIFIED',evidence:[],updatedAt:'2026-10-25T19:00:00Z'} as any;mocks.docs.set('housekeeping-'+staffDate,{[workId]:record});
 let view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(view.map.data?.find(r=>r.room.id==='room-24')?.status).toBe('BLOCKED');
 row.roomMovePhysicalReconciliations=[{operationId:'synthetic-operation',caseId:row.id,caseSafetyKey:roomMoveCaseSafetyKey(row),originalRequirementId:'original-guest',propertyId:staffProperty,date:staffDate,unitId:unit,workId,sourceRef:workId,requirementId:'current-turnover',reconciledAt:'2026-10-27T18:59:59Z',sourceAt:'2026-10-27T18:59:30Z',sourceRevision:3,actorId:'synthetic-frontdesk',actorName:'Synthetic Front Desk',note:'Physically reconciled exact unit'}];
 view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(view.map.data?.find(r=>r.room.id==='room-24')?.status).toBe('BLOCKED');
 record.status='OPEN';record.updatedAt='2026-10-27T18:59:59Z';const before=JSON.stringify([...mocks.docs]);view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});
 expect(view.map.data?.find(r=>r.room.id==='room-24')?.status).not.toBe('BLOCKED');expect(view.map.data?.some(r=>r.readiness==='READY')).toBe(false);expect(row.status).toBe('OPEN');expect(row.guestOutcome).toBe('UNKNOWN');expect(JSON.stringify([...mocks.docs])).toBe(before);expect(fetch).not.toHaveBeenCalled();
});
it.each(positions)('%s receives only authorized booked-birthday names without DOB or financial fields',async role=>{
 const guest={reservationID:'synthetic-expected',guestID:'synthetic-expected',guestName:'Synthetic Advance Birthday',birthDate:'1990-10-28',checkIn:'2026-10-28',checkOut:'2026-10-30',status:'confirmed',birthdayToday:false,birthdayDate:'2026-10-28',birthdayInDays:1};
 const base=dobFixture();Object.assign(base,{date:staffDate,horizonEnd:'2026-11-02',status:'PARTIAL',todayCheck:{date:staffDate,lastAttemptAt:staffInstant,confirmedAt:staffInstant,status:'COMPLETE',partialCoverage:true,scope:'VERIFIED_CURRENT_GUESTS',birthdays:[],upcomingBirthdays:[]}});
 base.roster={...base.roster,guests:[],verifiedMembershipGuestKeys:[]};base.birthdays={...base.birthdays,guests:[guest as import('@/server/cloudbeds-guest-intelligence').GuestSignal],membershipObservedAt:staffInstant,observedAtByGuest:{'g:synthetic-expected':staffInstant},evidence:{'g:synthetic-expected':'DOB_PRESENT'}};
 vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(base);const p=profileFor(role),allowed=staffOverviewAccess(p,'staff').birthdays,v=await loadStaffOverview(p,userFor(role)),payload=JSON.stringify(v);
 if(allowed)expect(v.context.data?.bookedBirthdays?.[0]).toMatchObject({guestName:'Synthetic Advance Birthday',stayStatus:'Expected',birthdayDate:'2026-10-28'});else expect(payload).not.toContain('Synthetic Advance Birthday');
 expect(payload).not.toMatch(/1990-10-28|birthDate|payments|cashRequests/);expect(fetch).not.toHaveBeenCalled();
});
const userFor=(role:Position):StoredUser=>({id:'synthetic-user',userCode:'91',displayName:'Synthetic Operator',role,active:true,createdAt:staffInstant});
it('counts distinct Cloudbeds blocks independently of internal holds',async()=>{
 const snapshot=(mocks.canonical.get('pms-today') as {data:ReturnType<typeof staffSourceFixture>['today']}).data;
 const read=async()=>(await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'})).condition.data?.controls;
 snapshot.housekeeping[0].roomBlocked=true;
 snapshot.housekeeping.push({...snapshot.housekeeping[0]});
 expect((await read())?.cloudbedsBlockedBeds).toBe(1);
 for(const unit of snapshot.housekeeping)unit.roomBlocked=false;
 expect((await read())?.cloudbedsBlockedBeds).toBe(0);
 snapshot.counts.housekeepingAvailable=false;
 expect((await read())?.cloudbedsBlockedBeds).toBeNull();
});
it.each(['house','staff'] as const)('%s map preserves an exact active Maintenance hold independently of training mode',async surface=>{
 const tools=mocks.docs.get('tools') as any;tools.maintenanceTickets=[{id:'synthetic-defect',sourceWorkId:`turnover-${staffDate}-cb-24-1`,defectImpact:'BLOCKING',status:'OPEN'}];
 const before=JSON.stringify([...mocks.docs]),v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});
 expect(v.map.inventory?.rooms.find(r=>r.roomId==='room-24')?.units.find(u=>u.unitId==='cb-24-1')).toMatchObject({state:'BLOCKED',houseHold:true,cloudbedsBlock:false});
 expect(JSON.stringify([...mocks.docs])).toBe(before);expect(fetch).not.toHaveBeenCalled();
});
it.each(['house','staff'] as const)('%s requests independent readiness when a broader source read fails on the current day',async surface=>{
 for(const scope of ['house','tools']){
 mocks.failScopes.clear();mocks.failScopes.add(scope);
 const view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});
 expect(view.map.inventory?.current).toBe(true);
 expect(view.map.readinessUnavailable).toBe(true);
 expect(view.map.inventory?.rooms.flatMap(room=>room.units).some(unit=>unit.state==='VACANT'||unit.state==='INCOMING')).toBe(false);
 }
});
function dobFixture():CloudbedsDobSnapshot{return {date:staffDate,status:'COMPLETE',roster:{quality:{status:'COMPLETE',populationComplete:true,observedPopulation:1,confirmedDobs:1,unresolved:0}},birthdays:{quality:{status:'COMPLETE',populationComplete:true,unresolved:0},confirmedAt:staffInstant,upcomingBirthdays:[{birthdayToday:true,birthdayInDays:0,birthdayDate:staffDate,guestName:'Synthetic Birthday Guest',birthDate:'1990-10-27'}]}} as CloudbedsDobSnapshot;}
it('projects only saved published activity checks on House Overview and reflects reopened checks',async()=>{
 const checks=Object.fromEntries(['details','brief','owner','readiness','guest-impact'].map(key=>['published-activity:'+key,true]));
 const scope='frontdesk-programming-'+staffDate;
 const load=()=>loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});
 mocks.docs.set(scope,checks);
 expect((await load()).preflights?.items).toContainEqual({eventId:'published-activity',kind:'ACTIVITY',name:'Synthetic Karaoke',ready:false});
 (mocks.docs.get('house') as {eventPreflight:Record<string,string>}).eventPreflight['published-activity']='READY';
 expect((await load()).preflights?.items).toContainEqual({eventId:'published-activity',kind:'ACTIVITY',name:'Synthetic Karaoke',ready:true});
 mocks.docs.set(scope,{...checks,'published-activity:owner':false});
 expect((await load()).preflights?.items).toContainEqual({eventId:'published-activity',kind:'ACTIVITY',name:'Synthetic Karaoke',ready:false});
});
it.each(['house','staff'] as const)('%s common map keeps the physical source boundary independent of Overview thirty-second qualification',async surface=>{
 const p=mocks.canonical.get('pms-today') as any,source=p.data,house=mocks.docs.get('house') as any,unit='123-3';
 source.housekeeping[0].roomID=unit;source.departures[0].assignedRooms[0].roomID=unit;
 const row={id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-10-25',reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',severity:'medium',status:'OPEN',roomId:'room-24',blockedUnitIds:[unit],guestOutcome:'UNKNOWN',guestOwner:'Reception',opsOwner:'Cleaning',detail:'Cloudbeds assignment moved from Synthetic A to Synthetic B. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',time:'2026-10-25T18:00:00Z'};house.guestCases=[row];
 for(const age of [0,31_000,120_000,300_001]){
  const at=new Date(Date.parse(staffInstant)-age).toISOString();source.asOf=at;p.sync={syncedAt:at,ageMs:age,freshness:age<=300_000?'LIVE':'STALE'};
  const before=JSON.stringify([...mocks.docs]),view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface}),bed=view.map.inventory?.rooms.find(r=>r.roomId==='room-24')?.units.find(u=>u.unitId===unit);
  expect({age,hold:bed?.houseHold}).toEqual({age,hold:age>300_000});expect(bed?.state).toBe(age>300_000?'BLOCKED':'CLEANING');if(age<=300_000)expect(bed).toMatchObject({releasePending:true,occupancy:'VACANT',reason:'Turnover pending or underway'});expect(view.map.inventory?.rooms.some(r=>r.units.some(u=>['VACANT','INCOMING'].includes(u.state)))).toBe(false);
  expect(view.today.state).toBe(age<=30_000?'CURRENT':'LAST_CONFIRMED');expect(JSON.stringify([...mocks.docs])).toBe(before);
 }
 const at=new Date(Date.parse(staffInstant)-120_000).toISOString();source.asOf=at;p.sync={syncedAt:at,ageMs:120_000,freshness:'LIVE'};Object.assign(row,{followUpStatus:'PENDING',followUpNote:'Synthetic human follow-up'});
 const protectedView=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(protectedView.map.inventory?.rooms.find(r=>r.roomId==='room-24')?.units.find(u=>u.unitId===unit)).toMatchObject({state:'BLOCKED',houseHold:true});expect(fetch).not.toHaveBeenCalled();
});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(staffInstant));mocks.docs.clear();mocks.canonical.clear();mocks.domains=[];mocks.fieldReads=[];vi.mocked(listAllRequirements).mockClear();mocks.fail=false;mocks.failScopes.clear();mocks.houseRead=false;mocks.authCalls=0;mocks.afterAuth=null;mocks.renderPermissions='ALL';
 vi.mocked(readCloudbedsDobSnapshot).mockReset().mockImplementation(async()=>dobFixture());const f=staffSourceFixture();mocks.docs.set('house',f.house);mocks.docs.set('tools',f.tools);mocks.docs.set('housekeeping-'+staffDate,{});mocks.model=f.model;
 for(const [domain,data]of [['pms-today',f.today],['guest-nationalities-current-v6',f.geography]] as const)mocks.canonical.set(domain,{data,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}});
 mocks.auth={profile:profileFor('Owner'),user:userFor('Owner')};
 vi.mocked(getThreeSOverview).mockClear();vi.mocked(readStaffGuestSignals).mockClear();
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Unexpected provider or financial request')}));
});

describe('Staff approved anonymous Signal response',()=>{
 it('Staff-only viewer has the same complete operational information as Owner House, with detail actions still governed',async()=>{
  const m=allFourSignalFixture();mocks.model=m;const owner=profileFor('Owner'),viewer={...profileFor('Volunteer'),permissions:['STAFF_OVERVIEW_VIEW'] as AccessProfile['permissions']},house=await loadStaffOverview(owner,userFor('Owner'),{surface:'house'}),staff=await loadStaffOverview(viewer,userFor('Volunteer'));
  for(const key of ['condition','context','programming','tomorrow','coverage','countries','map','rooftop','today','turnoverProgress','categoryOccupancy','priorities'] as const)expect(staff[key]).toEqual(house[key]);
  expect(staff.yesterday.source).toContain('Daily Brief');
  expect(house.yesterday).toMatchObject({state:'UNAVAILABLE',data:{date:'2026-10-26',occupancyPct:null,guests:null}});
  expect(house.programming.data?.[0].activityBrief).toEqual({source:'PUBLISHED_DATED_BRIEF',propertyId:staffProperty,eventId:'published-activity',date:staffDate,status:'PUBLISHED',owner:'Synthetic Lead'});
  const expected=projectGuestSignals(m,true);expected.items=expected.items?.map(({href,...item})=>item);expect(staff.experience.data?.signals).toEqual(expected);expect(staff.experience.data?.reputation).toEqual(house.experience.data?.reputation);expect(canAccessProductionPath(viewer,'/operations/signals')).toBe(false);expect(canAccessProductionPath(viewer,'/operations/money')).toBe(false);
 });
 it.each(positions)('%s sees every operational card and all four concerns without gaining action permissions',async role=>{
  const p=profileFor(role),before=structuredClone(p);mocks.model=allFourSignalFixture();const v=await loadStaffOverview(p,userFor(role));
  for(const key of ['condition','context','programming','coverage','countries','map','today','yesterday','experience','priorities'] as const)expect(v[key].state).not.toBe('RESTRICTED');
  expect(v.experience.data?.signals?.active).toBe(4);expect(v.coverage.data?.scope).toBe('PROPERTY');expect(v.coverage.data?.shifts).toHaveLength(2);
  expect(JSON.stringify(v)).not.toMatch(new RegExp(PRIVATE_MARKER+'|'+SIGNAL_PRIVATE+'|birthDate|1990-10-27|evidence_json|source_json|payments|cashRequests'));
  expect(p).toEqual(before);expect(mocks.domains.some(d=>/accommodation|finance|accounting|parrot/i.test(d))).toBe(false);
 });
 it.each(['Owner','Reception','General Manager'] as const)('%s receives all four House operational concerns without financial or private fields',async role=>{
  const m=allFourSignalFixture();mocks.model=m;mocks.auth={profile:profileFor(role),user:userFor(role)};
  const response=await GET(new Request('http://house.test/api/operations/staff-overview')),body=await response.json(),expected=projectGuestSignals(m,true);
  if(role==='Reception')expected.items=expected.items?.map(({href,...item})=>item);
  expect(response.status).toBe(200);expect(body.experience.data.signals).toEqual(expected);expect(body.experience.data.signals.active).toBe(4);
  expect(JSON.stringify(body)).not.toMatch(new RegExp(SIGNAL_PRIVATE+'|'+PRIVATE_MARKER+'|evidence_json|source_json|metrics_json|payments|cashRequests|eventResults|revenueStrategy'));
  expect(getThreeSOverview).not.toHaveBeenCalled();expect(mocks.domains.some(d=>/accommodation|finance|accounting|parrot/i.test(d))).toBe(false);
  for(const read of mocks.fieldReads)expect(read.fields.join(',')).not.toMatch(/payments|cashRequests|cashSources|eventResults|eventPlans|revenueStrategy|auditTrail/);
  expect(vi.mocked(listAllRequirements).mock.calls.map(([input])=>input?.source).sort()).toEqual(['CLOUDBEDS','EVENT','GUEST','HOUSEKEEPING','MAINTENANCE']);
  if(process.env.STAFF_SIGNAL_EVIDENCE_DIR&&role==='Reception'){mkdirSync(process.env.STAFF_SIGNAL_EVIDENCE_DIR,{recursive:true});writeFileSync(join(process.env.STAFF_SIGNAL_EVIDENCE_DIR,'all-four.json'),JSON.stringify(body,null,2))}
 });
 it.each(['Owner','Reception','General Manager'] as const)('%s sees useful approved concerns without private records or a management data fetch',async role=>{
  mocks.model=approvedSignalFixture();mocks.auth={profile:profileFor(role),user:userFor(role)};
  const response=await GET(new Request('http://house.test/api/operations/staff-overview')),body=await response.json();
  expect(response.status).toBe(200);expect(body.experience.data.signals.active).toBe(2);
  expect(body.experience.data.signals.items.map((s:{category:string})=>s.category)).toEqual(['Reception service','Activity value']);
  expect(body.experience.data.signals.items.map((s:{responsibleFunction:string})=>s.responsibleFunction)).toEqual(['Front Desk / Operations','Operations / Activities']);
  expect(JSON.stringify(body)).not.toMatch(new RegExp(SIGNAL_PRIVATE+'|evidence_json|source_json|createdBy|investigation'));
  expect(getThreeSOverview).not.toHaveBeenCalled();expect(readStaffGuestSignals).toHaveBeenCalledOnce();
  expect(body.experience.data.signals.items.every((s:{href?:string})=>Boolean(s.href))).toBe(role!=='Reception');
 });
 it('keeps the House source path unchanged and captures actual before/after Staff payload evidence',async()=>{
  mocks.model=approvedSignalFixture();const p=profileFor('Reception'),u=userFor('Reception');
  const before=await loadStaffOverview(p,u,{surface:'house'}),after=await loadStaffOverview(p,u);
  expect(before.experience.data?.signals?.items?.every(s=>s.title==='Management review required')).toBe(true);
  expect(getThreeSOverview).toHaveBeenCalledWith({manualDetails:false});
  expect(after.experience.data?.signals?.items?.[0].description).toBe('Guest reported poor reception service.');
  if(process.env.STAFF_SIGNAL_EVIDENCE_DIR){mkdirSync(process.env.STAFF_SIGNAL_EVIDENCE_DIR,{recursive:true});for(const [name,data]of [['before',before],['after',after]] as const)writeFileSync(join(process.env.STAFF_SIGNAL_EVIDENCE_DIR,name+'.json'),JSON.stringify(data,null,2))}
 });
 it('a failed safe source does not produce current zero or leak its error',async()=>{
  vi.mocked(readStaffGuestSignals).mockRejectedValueOnce(Error(SIGNAL_PRIVATE));const body=await (await GET(new Request('http://house.test/api/operations/staff-overview'))).json();
  expect(body.experience.data.signals).toBeNull();expect(JSON.stringify(body)).not.toContain(SIGNAL_PRIVATE);
 });
 it('Staff admission reads operational Signals without granting management detail access',async()=>{const p={...profileFor('Reception'),permissions:['STAFF_OVERVIEW_VIEW'] as AccessProfile['permissions']};const v=await loadStaffOverview(p,userFor('Reception'));expect(readStaffGuestSignals).toHaveBeenCalledWith(false);expect(getThreeSOverview).not.toHaveBeenCalled();expect(v.experience.data?.signals?.items?.every(s=>!s.href)).toBe(true)});
});
describe('canonical brief owner in the existing Overview projection',()=>{
 it('serves the same scoped schedule and Calendar lead to Front Desk without the rest of Overview',async()=>{
  const overview=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});
  const response=await GET(new Request('http://house.test/api/operations/staff-overview?sections=house-team'));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ok:true,propertyId:overview.propertyId,operatingDate:overview.operatingDate,
   operatingDateConfirmed:overview.operatingDateConfirmed,coverage:overview.coverage,programming:overview.programming});
 });
 it('denies a roster read if the user only has standing coverage access',async()=>{
  mocks.auth={user:userFor('Reception'),profile:{...profileFor('Reception'),permissions:['FRONT_DESK_VIEW','HOUSE_COVERAGE_VIEW']}};
  const response=await GET(new Request('http://house.test/api/operations/staff-overview?sections=house-team'));
  expect(response.status).toBe(403);expect(mocks.houseRead).toBe(false);
 });
 it('reuses one existing Tools field read, retaining original clock and all Calendar values without loading plans/results',async()=>{
  const value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'}),activity=value.programming.data?.find(row=>row.id==='published-activity');
  expect(activity).toMatchObject({title:'Synthetic Karaoke',start:'20:00',end:'23:00',owner:'Synthetic Lead',activityBrief:{source:'PUBLISHED_DATED_BRIEF',propertyId:staffProperty,eventId:'published-activity',date:staffDate,status:'PUBLISHED',owner:'Synthetic Lead'}});expect(value.programming.asOf).toBe(staffInstant);
  const reads=mocks.fieldReads.filter(row=>row.scope==='tools');expect(reads).toHaveLength(1);expect(reads[0].fields).not.toContain('eventPlans');expect(reads[0].fields).not.toContain('eventResults');expect(fetch).not.toHaveBeenCalled();
 });
 it('uses the existing explicit assigned-lead access without granting any permissions or changing owner text',async()=>{
  const tools=structuredClone(mocks.docs.get('tools')) as import('@/domain/tools').ToolsState;tools.calendarEvents[0].eventLeadPersonId='PERSON-synthetic';mocks.docs.set('tools',tools);const viewer={...profileFor('Volunteer'),permissions:['STAFF_OVERVIEW_VIEW'] as AccessProfile['permissions']},before=structuredClone(viewer),value=await loadStaffOverview(viewer,userFor('Volunteer'));
  expect(value.programming.data?.[0].activityBrief?.owner).toBe('Synthetic Lead');expect(viewer).toEqual(before);expect(tools.calendarEvents[0].owner).toBe('Synthetic Lead');
 });
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
describe('Staff Overview authority and source projection',()=>{
 it.each(['house','staff'] as const)('%s separates checked current birthdays from partial coverage and preserves failure/expiry',async surface=>{
  const d=dobFixture(),today=d.birthdays.upcomingBirthdays[0],tomorrow={...today,guestName:'Synthetic Tomorrow Guest',birthdayToday:false,birthdayInDays:1,birthdayDate:'2026-10-28'};
  d.status='PARTIAL';Object.assign(d.roster.quality,{status:'PARTIAL',populationComplete:false});Object.assign(d.birthdays.quality,{status:'PARTIAL',populationComplete:false});d.birthdays.confirmedAt=null;
  d.todayCheck={date:staffDate,lastAttemptAt:staffInstant,confirmedAt:staffInstant,status:'COMPLETE',partialCoverage:true,scope:'VERIFIED_CURRENT_GUESTS',birthdays:[today],upcomingBirthdays:[today,tomorrow]};
  vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(d);let v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});
  expect(v.context.data).toMatchObject({birthdays:1,birthdaysTomorrow:1,birthdayNames:['Synthetic Birthday Guest'],birthdayTomorrowNames:['Synthetic Tomorrow Guest'],birthdayActive:true,birthdayEvidence:{state:'CURRENT',asOf:staffInstant}});expect(v.context.data?.birthdayEvidence?.detail).toContain('Partial DOB coverage');
  const candle=()=>renderToStaticMarkup(React.createElement(CanonicalBirthdayCoverage,{birthdayToday:v.context.data?.birthdayActive}));expect(candle()).toContain('flame');
  d.todayCheck.status='FAILED';vi.setSystemTime(Date.parse(staffInstant)+300000);v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(v.context.data).toMatchObject({birthdays:null,birthdayActive:true,birthdayTomorrowNames:['Synthetic Tomorrow Guest'],birthdayLastConfirmed:{today:1,tomorrow:1,asOf:staffInstant}});expect(candle()).toContain('flame');
  vi.setSystemTime(Date.parse(staffInstant)+600001);v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(v.context.data?.birthdays).toBeNull();expect(candle()).not.toContain('flame');
  vi.setSystemTime(Date.parse(staffInstant)+300000);d.todayCheck={...d.todayCheck,status:'COMPLETE',confirmedAt:new Date().toISOString(),lastAttemptAt:new Date().toISOString(),birthdays:[],upcomingBirthdays:[]};v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(v.context.data).toMatchObject({birthdays:0,birthdaysTomorrow:0,birthdayNames:[],birthdayActive:false});expect(v.context.data?.birthdayEvidence?.detail).toContain('No confirmed birthdays today.');expect(candle()).not.toContain('flame');
  d.todayCheck.birthdays=[today];d.todayCheck.upcomingBirthdays=[today,tomorrow];const base=profileFor('Reception'),restricted={...base,permissions:base.permissions==='ALL'?[]:base.permissions.filter(p=>p!=='GUEST_MOMENTS_VIEW')},body=JSON.stringify(await loadStaffOverview(restricted,userFor('Reception'),{surface}));if(surface==='house')expect(body).not.toContain('Synthetic Tomorrow Guest');else expect(body).toContain('Synthetic Tomorrow Guest');expect(fetch).not.toHaveBeenCalled();
 });
 it.each(['house','staff'] as const)('%s projects retained names from a failed producer with original time and unknown current counts',async surface=>{
  const d=dobFixture(),original=new Date(Date.parse(staffInstant)-300000).toISOString();d.todayCheck={date:staffDate,lastAttemptAt:staffInstant,confirmedAt:original,status:'FAILED',partialCoverage:true,birthdays:d.birthdays.upcomingBirthdays};d.status='FAILED';
  vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});
  expect(v.context.data).toMatchObject({birthdays:null,birthdayActive:true,birthdayLastConfirmed:{today:1,asOf:original},birthdayLastConfirmedNames:['Synthetic Birthday Guest'],birthdayEvidence:{state:'LAST_CONFIRMED',asOf:original}});
  const candle=(value:typeof v)=>renderToStaticMarkup(React.createElement(CanonicalBirthdayCoverage,{birthdayToday:value.context.data?.birthdayActive}));expect(candle(v)).toContain('flame');const failedRead=retainOverviewDisplay(v,v,staffDate,Date.parse(staffInstant),true);expect(candle(failedRead)).toContain('flame');expect(candle(currentOverviewGuestFacts(failedRead,staffDate,Date.parse(original)+600001))).not.toContain('flame');
  expect(v.context.data?.birthdayEvidence?.detail).toContain('unknown');expect(v.context.data?.birthdayEvidence?.detail).toContain('Partial DOB coverage');
  d.todayCheck.birthdays=[];d.birthdays.upcomingBirthdays=[];const removed=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(removed.context.data?.birthdayLastConfirmedNames).toBeUndefined();expect(removed.context.data?.birthdayLastConfirmed).toBeUndefined();expect(candle(removed)).not.toContain('flame');
  const base=profileFor('Reception'),restricted={...base,permissions:base.permissions==='ALL'?[]:base.permissions.filter(p=>p!=='GUEST_MOMENTS_VIEW')};expect(JSON.stringify(await loadStaffOverview(restricted,userFor('Reception'),{surface}))).not.toContain('Synthetic Birthday Guest');
 });
 it('confirmed missing Housekeeping work shows zero saved submissions with an incomplete Context, never completed inspections',async()=>{mocks.docs.delete('housekeeping-'+staffDate);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.turnovers).toBe(1);expect(v.context.data?.awaitingVerification).toBe(0);expect(v.context.state).toBe('INCOMPLETE');});
 it('complete fresh birthday slice survives partial roster coverage and retains a genuine confirmed zero',async()=>{const d=dobFixture();d.status='PARTIAL';d.roster.quality.status='PARTIAL';d.roster.quality.populationComplete=false;d.birthdays.upcomingBirthdays=[];vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(0);expect(v.context.state).toBe('INCOMPLETE');expect(JSON.stringify(v.context)).not.toContain(PRIVATE_MARKER);});
 it('failed Housekeeping read preserves known turnover demand but never manufactures zero submissions',async()=>{mocks.failScopes.add('housekeeping-'+staffDate);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data).toMatchObject({turnovers:1,awaitingVerification:null,verificationEvidence:{state:'UNAVAILABLE'}});expect(v.context.data?.verificationEvidence?.detail).toContain('read unavailable');expect(v.context.state).toBe('INCOMPLETE');expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER)});
 it('confirmed missing work has explicit checked provenance and does not create a work document',async()=>{mocks.docs.delete('housekeeping-'+staffDate);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.verificationEvidence).toMatchObject({state:'INCOMPLETE',asOf:staffInstant});expect(v.context.data?.verificationEvidence?.detail).toContain('No saved Housekeeping work');expect(mocks.docs.has('housekeeping-'+staffDate)).toBe(false);expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false)});
 it('saved empty work is a genuine zero submitted count while independent readiness stays unproven',async()=>{const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.awaitingVerification).toBe(0);expect(v.context.data?.verificationEvidence?.state).toBe('CURRENT');expect(v.context.state).toBe('CURRENT');expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false)});
 it('counts only effective canonical SUBMITTED work and leaves saved statuses unchanged',async()=>{const records={['turnover-'+staffDate+'-cb-24-1']:{status:'SUBMITTED',evidence:[]}};mocks.docs.set('housekeeping-'+staffDate,records);const before=structuredClone(records);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.awaitingVerification).toBe(1);expect(mocks.docs.get('housekeeping-'+staffDate)).toEqual(before);expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false)});
 it('malformed work document cannot be counted as a confirmed empty record',async()=>{mocks.docs.set('housekeeping-'+staffDate,[]);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.awaitingVerification).toBeNull();expect(v.context.data?.verificationEvidence?.state).toBe('UNAVAILABLE')});
 it('retained PMS counts remain labeled last confirmed',async()=>{const p=mocks.canonical.get('pms-today') as {sync:{ageMs:number;freshness:string}};p.sync.ageMs=31_000;p.sync.freshness='STALE';const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.turnovers).toBe(1);expect(v.context.data?.turnoverEvidence?.state).toBe('LAST_CONFIRMED');expect(v.context.state).toBe('LAST_CONFIRMED')});
 it('retains valid future checkout planning while the separate thirty-second Overview evidence remains last confirmed',async()=>{
  const at=`${staffDate}T16:14:19.466Z`,sourceAt=`${staffDate}T16:10:28.494Z`;vi.setSystemTime(new Date(at));
  const p=mocks.canonical.get('pms-today') as {data:import('@/server/cloudbeds').CloudbedsTodaySnapshot;sync:{syncedAt:string;ageMs:number;freshness:string}},source=p.data;
  const stay={...source.departures[0],status:'checked_in',sourceStatus:'checked_in',checkOut:staffDate};source.asOf=sourceAt;source.arrivals=[];source.departures=[stay];source.inHouse=[stay];source.counts.inHouseReservations=1;source.housekeeping[0].roomOccupied=true;source.housekeeping[0].occupancyState='OCCUPIED';p.sync={syncedAt:sourceAt,ageMs:230972,freshness:'LIVE'};
  const before=JSON.stringify(p);vi.mocked(getCurrentRequirementPopulation).mockClear();
  const view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));const call=vi.mocked(getCurrentRequirementPopulation).mock.calls.at(-1)?.[0];
  const row=call?.queue?.turnover.find(item=>item.readinessReason==='DEPARTURE');expect(row).toMatchObject({kind:'RECONCILE',workReleased:false,departureCheckout:{state:'NOT_DUE',checkoutTime:apapacho.operatingRhythm.checkout}});expect(row?.dueAt).not.toBe('Resolve now');
  expect(call?.queue?.sourceFreshness).toBe('STALE');expect(call?.today?.sync.freshness).toBe('STALE');expect(view.today.state).toBe('LAST_CONFIRMED');expect(view.context.data?.turnoverEvidence?.state).toBe('LAST_CONFIRMED');expect(view.map.data?.some(room=>room.readiness==='READY')).toBe(false);
  expect(JSON.stringify(p)).toBe(before);expect(fetch).not.toHaveBeenCalled();
 });
 it('expired PMS evidence cannot establish turnover or the absence of submissions',async()=>{const p=mocks.canonical.get('pms-today') as {sync:{ageMs:number}};p.sync.ageMs=900_001;const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data).toMatchObject({turnovers:null,awaitingVerification:null});expect(v.context.state).toBe('INCOMPLETE')});
 it('complete birthday source is independent of overall PARTIAL status and displays confirmed positives only',async()=>{const d=dobFixture();d.status='PARTIAL';vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(1);expect(v.context.data?.birthdayEvidence?.state).toBe('CURRENT');expect(JSON.stringify(v.context)).not.toMatch(/guestName|birthDate|1990-10-27|SYNTHETIC_FINANCIAL/)});
 it('partial birthday coverage can report confirmed positives with an explicit lower-bound qualification',async()=>{const d=dobFixture();d.birthdays.quality.status='PARTIAL';d.birthdays.quality.populationComplete=false;vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(1);expect(v.context.data?.birthdayEvidence?.state).toBe('INCOMPLETE');expect(v.context.data?.birthdayEvidence?.detail).toContain('additional birthdays may be unconfirmed')});
 it('partial birthday population cannot establish a zero',async()=>{const d=dobFixture();d.birthdays.quality.status='PARTIAL';d.birthdays.quality.populationComplete=false;d.birthdays.upcomingBirthdays=[];vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBeNull();expect(v.context.data?.birthdayEvidence?.state).toBe('INCOMPLETE')});
 it('confirmed zero birthdays never asserts universal DOB knowledge',async()=>{const d=dobFixture();d.birthdays.upcomingBirthdays=[];d.roster.quality.confirmedDobs=0;vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(0);expect(v.context.data?.birthdayEvidence?.detail).toContain('zero does not prove every guest DOB is known');expect(v.context.state).toBe('INCOMPLETE')});
 it.each([null,'invalid','2026-10-27T18:49:59Z','2026-10-27T19:00:01Z'])('missing, malformed, expired or future birthday confirmation %s is unavailable',async stamp=>{const d=dobFixture();d.birthdays.confirmedAt=stamp;vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBeNull();expect(v.context.data?.birthdayEvidence?.state).toBe(stamp==='2026-10-27T18:49:59Z'?'LAST_CONFIRMED':'INCOMPLETE');if(stamp==='2026-10-27T18:49:59Z')expect(v.context.data?.birthdayLastConfirmed?.today).toBe(1)});
 it('the existing ten-minute birthday boundary is preserved',async()=>{const d=dobFixture();d.birthdays.confirmedAt='2026-10-27T18:50:00Z';vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);expect((await loadStaffOverview(profileFor('Owner'),userFor('Owner'))).context.data?.birthdays).toBe(1)});
 it.each(['missing-quality','missing-list','malformed-list'])('incomplete birthday record %s does not break known turnover facts or manufacture a zero',async kind=>{const d=dobFixture(),slice=d.birthdays as unknown as Record<string,unknown>;if(kind==='missing-quality')delete slice.quality;else if(kind==='missing-list')delete slice.upcomingBirthdays;else slice.upcomingBirthdays=[null];vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBeNull();expect(v.context.data?.turnovers).toBe(1);expect(v.context.state).toBe('INCOMPLETE')});
 it.each(['missing','failed','wrong-date'])('birthday source %s never becomes a healthy zero',async kind=>{if(kind==='missing')vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(null);else if(kind==='failed')vi.mocked(readCloudbedsDobSnapshot).mockRejectedValueOnce(Error(PRIVATE_MARKER));else{const d=dobFixture();d.date='2026-10-26';vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d)}const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBeNull();expect(v.context.state).toBe('INCOMPLETE');expect(JSON.stringify(v.context)).not.toContain(PRIVATE_MARKER)});
 it('retained birthday confirmation after a failed source attempt is explicit',async()=>{const d=dobFixture();d.status='FAILED';vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(1);expect(v.context.data?.birthdayEvidence?.state).toBe('LAST_CONFIRMED');expect(v.context.state).toBe('LAST_CONFIRMED')});
 it('birthday authority is independent of an unconfirmed operating date',async()=>{mocks.docs.delete('house');const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.operatingDateConfirmed).toBe(false);expect(v.context.data?.birthdays).toBe(1);expect(v.context.data?.birthdayDate).toBe(staffDate);expect(v.context.state).not.toBe('CURRENT')});
 it('House birthday capability still grants no unrelated turnover or raw guest information',async()=>{const p={...profileFor('Reception'),permissions:['HOUSE_OVERVIEW_VIEW','GUEST_VIEW','GUEST_MOMENTS_VIEW'] as AccessProfile['permissions']};const v=await loadStaffOverview(p,userFor('Reception'),{surface:'house'});expect(v.context.data).toMatchObject({birthdays:1,turnovers:null,awaitingVerification:null,turnoverEvidence:{state:'RESTRICTED'},verificationEvidence:{state:'RESTRICTED'}});expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER)});
 it('House without birthday capability still reads no DOB or count',async()=>{const p={...profileFor('Reception'),permissions:['HOUSE_OVERVIEW_VIEW','TODAY_CONTEXT_VIEW'] as AccessProfile['permissions']};const v=await loadStaffOverview(p,userFor('Reception'),{surface:'house'});expect(readCloudbedsDobSnapshot).not.toHaveBeenCalled();expect(v.context.data?.birthdays).toBeNull();expect(v.context.data?.birthdayEvidence).toMatchObject({state:'RESTRICTED',asOf:null})});
 it.each(positions)('%s has only the approved Staff page addition and receives no confidential payload',async role=>{
  const profile=profileFor(role);expect(staffOverviewAccess(profile).page).toBe(true);expect(canAccessProductionPath(profile,STAFF_OVERVIEW_PATH)).toBe(true);
  const data=await loadStaffOverview(profile,userFor(role));expect(data.ok).toBe(true);expect(JSON.stringify(data)).not.toContain(PRIVATE_MARKER);expect(data.propertyId).toBe(staffProperty);expect(fetch).not.toHaveBeenCalled();expect(mocks.domains.some(d=>/finance|accounting|parrot|management/i.test(d))).toBe(false);
  if(process.env.STAFF_OVERVIEW_EVIDENCE_DIR){mkdirSync(process.env.STAFF_OVERVIEW_EVIDENCE_DIR,{recursive:true});writeFileSync(join(process.env.STAFF_OVERVIEW_EVIDENCE_DIR,role.replaceAll(' ','-')+'.json'),JSON.stringify(data,null,2));}
 });
 it.each(['Cleaning Lead','Cleaning','Bar Manager','Bar','Volunteer'] as const)('%s does not inherit House Overview or financial capabilities',role=>{expect(rolePermissions[role]).toContain('STAFF_OVERVIEW_VIEW');expect(rolePermissions[role]).not.toContain('HOUSE_OVERVIEW_VIEW');expect(rolePermissions[role]).not.toContain('OWNER_FINANCIAL_PULSE');expect(rolePermissions[role]).not.toContain('OWNER_FINANCIAL_HEALTH')});
 it('Staff page admission grants every operational card without granting detail/edit routes or finances',async()=>{const p={...profileFor('Volunteer'),permissions:['STAFF_OVERVIEW_VIEW'] as AccessProfile['permissions']},before=structuredClone(p);const v=await loadStaffOverview(p,userFor('Volunteer'));for(const k of ['condition','context','programming','coverage','countries','map','today','yesterday','experience','priorities'] as const)expect(v[k].state).not.toBe('RESTRICTED');for(const path of ['/operations/signals','/tools/schedule','/operations/money'])expect(canAccessProductionPath(p,path)).toBe(false);expect(p).toEqual(before);expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER)});
 it('Staff sees the property published roster, without private Person fields or draft assignments',async()=>{const v=await loadStaffOverview(profileFor('Volunteer'),userFor('Volunteer'));expect(v.coverage.data?.scope).toBe('PROPERTY');expect(v.coverage.data?.shifts.map(s=>s.id)).toEqual(['own-shift','other-shift']);expect(v.coverage.data?.shifts[0]).not.toHaveProperty('notes');expect(v.coverage.data?.shifts[0]).not.toHaveProperty('authUserId')});
 it('department actor can view the complete Overview roster while draft assignments stay excluded',async()=>{const v=await loadStaffOverview(profileFor('Bar Manager'),userFor('Bar Manager'));expect(v.coverage.data?.scope).toBe('PROPERTY');expect(v.coverage.data?.shifts.map(s=>s.id)).toEqual(['own-shift','other-shift'])});
 it('Overview viewing does not require or manufacture a Person binding',async()=>{const u={...userFor('Volunteer'),id:'unbound',displayName:'Synthetic Operator'};const v=await loadStaffOverview(profileFor('Volunteer'),u);expect(v.coverage.data?.shifts.map(s=>s.id)).toEqual(['own-shift','other-shift']);expect(JSON.stringify(v.coverage)).not.toContain('authUserId')});
 it('Owner receives published programming, aggregate countries and operational Signal information without evidence',async()=>{const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.programming.data?.map(x=>x.title)).toEqual(['Synthetic Karaoke']);expect(v.countries.data?.representedGuests).toBe(3);expect(v.experience.data?.signals?.strongest?.title).toBe('Synthetic operational concern');expect(v.experience.data?.signals?.strongest).toHaveProperty('standardLabel');expect(v.context.data?.birthdays).toBe(1);expect(v.yesterday.source).toContain('not a full-day total')});
 it('uses the established normal canonical refresh and preserves canonical guest-count bases',async()=>{vi.mocked(getCanonicalCloudbedsToday).mockClear();const v=await loadStaffOverview(profileFor('Reception'),userFor('Reception'));expect(getCanonicalCloudbedsToday).toHaveBeenCalledExactlyOnceWith();expect(v.today.data).toMatchObject({guests:3,arrivals:2,departures:1,occupancyPct:81.97});expect(fetch).not.toHaveBeenCalled()});
 it('recorded operating risk cannot be replaced by a stable House condition',async()=>{const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.data?.controls?.event.atRisk).toBe(1);expect(v.condition.data?.condition).not.toBe('STABLE');expect(v.condition.data?.signalCount).toBeGreaterThan(0)});
 it('critical maintenance uses the existing failed-control rule without exposing its title',async()=>{const tools=mocks.docs.get('tools') as {maintenanceTickets:unknown[]};tools.maintenanceTickets=[{id:'maintenance',severity:'CRITICAL',status:'OPEN',title:PRIVATE_MARKER,detail:PRIVATE_MARKER,area:'Kitchen'}];const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.data?.condition).toBe('ACTION_REQUIRED');expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER)});
 it('client role query cannot grant management links or financial access to a Staff viewer',async()=>{mocks.model=allFourSignalFixture();mocks.auth={user:userFor('Volunteer'),profile:{...profileFor('Volunteer'),permissions:['STAFF_OVERVIEW_VIEW']}};const response=await GET(new Request('http://house.test/api/operations/staff-overview?role=Owner'));expect(response.status).toBe(200);const v=await response.json();expect(v.experience.data.signals.active).toBe(4);expect(v.experience.data.signals.items.every((s:{href?:string})=>!s.href)).toBe(true);expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER)});
 it('retained freshness is explicit, then unavailable beyond existing stale limit',async()=>{const p=mocks.canonical.get('pms-today') as {sync:{ageMs:number}};p.sync.ageMs=31_000;expect((await loadStaffOverview(profileFor('Owner'),userFor('Owner'))).today.state).toBe('LAST_CONFIRMED');p.sync.ageMs=16*60_000;const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.today.data).toBeNull();expect(v.map.data).toHaveLength(27);expect(v.map.data?.every(r=>r.status==='UNKNOWN')).toBe(true);expect(v.map.state).toBe('UNAVAILABLE');expect(v.today.state).toBe('UNAVAILABLE')});
 it('does not substitute a different property or service date snapshot',async()=>{const p=mocks.canonical.get('pms-today') as {data:{date:string;property:{id:string}}};p.data.property.id='other';let v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.today.data).toBeNull();p.data.property.id=staffProperty;p.data.date='2026-10-26';v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.today.data).toBeNull()});
 it('source failure never becomes a healthy zero or leaks an error body',async()=>{mocks.fail=true;const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.data).toBeNull();expect(v.coverage.data).toBeNull();expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER)});
 it('a saved legacy READY control cannot replace independent physical verification',async()=>{const h=mocks.docs.get('house') as {roomControls:Record<string,{status:string}>};h.roomControls['room-24']={status:'READY'};const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.map.data?.find(r=>r.room.id==='room-24')?.status).not.toBe('READY')});
 it.each([401,403])('HTTP %i admission denial reads no canonical data',async code=>{mocks.auth={response:Response.json({error:'Denied'},{status:code})};const r=await GET(new Request('http://house.test/api/operations/staff-overview'));expect(r.status).toBe(code);expect(mocks.houseRead).toBe(false)});
 it('direct wrong-property query is denied before any source lookup',async()=>{const r=await GET(new Request('http://house.test/api/operations/staff-overview?propertyId=other'));expect(r.status).toBe(403);expect(mocks.houseRead).toBe(false)});
 it('effective permission revocation during a read cannot return the previous payload',async()=>{mocks.afterAuth={response:Response.json({error:'Revoked'},{status:403})};const r=await GET(new Request('http://house.test/api/operations/staff-overview'));expect(r.status).toBe(403);expect(await r.text()).not.toContain('Synthetic Karaoke')});
 it('card-level permission change during read is denied even if Staff page remains allowed',async()=>{mocks.afterAuth={user:userFor('Owner'),profile:{...profileFor('Owner'),permissions:['STAFF_OVERVIEW_VIEW']}};expect((await GET(new Request('http://house.test/api/operations/staff-overview'))).status).toBe(403)});
 it('authorized API response is non-cacheable and has no write action',async()=>{const r=await GET(new Request('http://house.test/api/operations/staff-overview'));expect(r.status).toBe(200);expect(r.headers.get('cache-control')).toBe('no-store');expect(JSON.stringify(await r.json())).not.toContain(PRIVATE_MARKER);expect(fetch).not.toHaveBeenCalled()});
});

describe('House and Staff share one nonfinancial operational truth',()=>{
 it.each(['house','staff'] as const)('%s server matches Front Desk DOB counts using one existing saved batch and preserves all inputs',async surface=>{
  const repeat=dobGuest('repeat',undefined,{checkIn:staffDate,checkOut:'2026-10-29'}),companion=dobGuest('companion',undefined,{reservationID:'shared',checkIn:staffDate,checkOut:'2026-10-29'});
  const rows=[repeat,companion,...Array.from({length:72},(_,i)=>dobGuest(`person-${i}`,i<11?null:'1990-01-01',{checkIn:staffDate,checkOut:'2026-10-29'}))];
  const population=dobToday(rows,9,staffInstant,staffDate),base=staffSourceFixture().today;
  Object.assign(base,{asOf:staffInstant,inHouse:population.inHouse,counts:{...base.counts,inHouseGuests:84}});base.inHouse.forEach(stay=>Object.assign(stay,{checkIn:staffDate,checkOut:'2026-10-29',assignedRooms:[]}));base.inHouse.find(stay=>stay.reservationID==='shared')!.guestCount++;
  const profiles={date:staffDate,guests:[...rows.map(g=>({...g,birthDate:null})),{...repeat,reservationID:'shared',birthDate:null}]},snapshot=dobSnapshot(rows,{complete:false,stamp:staffInstant,serviceDate:staffDate});
  mocks.canonical.set('pms-today',{data:base,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}});mocks.canonical.set('guests-current-v5',{data:profiles,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}});vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(snapshot);
  const before=JSON.stringify([base,profiles,snapshot]),batch=vi.mocked(readCanonicalDataMany);batch.mockClear();
  const view=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface,externalCategoryOccupancy:true});
  expect(batch).toHaveBeenCalledOnce();expect(batch.mock.calls[0][0]).toEqual([...(surface==='house'?['reporting-2026-10-26','overview-guest-day-v1-2026-10-26','guest-journeys-rolling-30-v1']:[]),'guest-nationalities-current-v6','guests-current-v5']);expect(batch.mock.calls[0][1]).toBe(staffProperty);
  const front=await readCurrentDobCoverage(staffDate),coverage=view.context.data?.dobCoverage;
  expect(coverage).toMatchObject({expectedGuests:83,dobKnown:63,dobIdentifiedMissing:11,dobUnresolved:9,reservationGuestPositions:84,duplicateGuestPositions:1,populationAsOf:staffInstant,dobEvidenceAsOf:staffInstant});expect(front.coverage).toMatchObject(coverage!);
  expect((await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface})).context.data?.dobCoverage).toEqual(coverage);
  expect(JSON.stringify([base,profiles,snapshot])).toBe(before);expect(JSON.stringify(view)).not.toContain('Synthetic person-');expect(fetch).not.toHaveBeenCalled();
  profiles.date='2026-10-26';expect((await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface})).context.data?.dobCoverage?.expectedGuests).toBe(84);
  profiles.date=staffDate;(mocks.canonical.get('guests-current-v5') as {sync:{syncedAt:string}}).sync.syncedAt='2026-10-27T18:00:00Z';expect((await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface})).context.data?.dobCoverage?.expectedGuests).toBe(84);
  mocks.canonical.delete('guests-current-v5');expect((await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface})).context.data?.dobCoverage?.expectedGuests).toBe(84);
 });
 it('same authority/property/date/snapshot preserves operational parity with House financial reads excluded from Staff',async()=>{const p=profileFor('Owner'),u=userFor('Owner'),{experience:houseExperience,categoryOccupancy:houseCategory,preflights,...house}=await loadStaffOverview(p,u,{surface:'house'}),{experience,categoryOccupancy,...staff}=await loadStaffOverview(p,u);expect(preflights?.operatingDate).toBe(house.operatingDate);expect(staff.preflights).toBeUndefined();expect(house).toEqual({...staff,yesterday:expect.objectContaining({state:'UNAVAILABLE',data:expect.objectContaining({date:'2026-10-26',occupancyPct:null})})});expect(staff.yesterday.source).toContain('Daily Brief');expect(experience.data?.signals).toEqual(projectGuestSignals(mocks.model as import('@/server/three-s-read').ThreeSOverview,true));expect(houseExperience.data?.signals?.strongest?.title).toBe('Management review required');expect(fetch).not.toHaveBeenCalled()});
 it.each(['missing','failed'])('missing or failed work %s cannot make House more certain than Staff',async state=>{if(state==='missing')mocks.docs.delete('housekeeping-'+staffDate);else mocks.failScopes.add('housekeeping-'+staffDate);const p=profileFor('Owner'),u=userFor('Owner'),house=await loadStaffOverview(p,u,{surface:'house'}),staff=await loadStaffOverview(p,u);expect(house.condition).toEqual(staff.condition);expect(house.condition.data?.condition).toBe('INCOMPLETE');expect(house.context).toEqual(staff.context);expect(house.context.state).toBe('INCOMPLETE');expect(house.map.data?.some(r=>r.readiness==='READY')).toBe(false)});
 it('House source admission uses existing House permission and does not require a new Staff grant',async()=>{const p={...profileFor('Reception'),permissions:profileFor('Reception').permissions==='ALL'?'ALL' as const:(profileFor('Reception').permissions as string[]).filter(x=>x!=='STAFF_OVERVIEW_VIEW') as AccessProfile['permissions']};expect(staffOverviewAccess(p).page).toBe(false);expect((await loadStaffOverview(p,userFor('Reception'),{surface:'house'})).ok).toBe(true);await expect(loadStaffOverview(p,userFor('Reception'))).rejects.toThrow('Overview access required')});
 it('a Staff-only grant cannot select the House authority path',async()=>{const p={...profileFor('Volunteer'),permissions:['STAFF_OVERVIEW_VIEW'] as AccessProfile['permissions']};await expect(loadStaffOverview(p,userFor('Volunteer'),{surface:'house'})).rejects.toThrow('Overview access required')});
 it('operating metric values, labels and assessments come from canonical PMS evidence only',async()=>{const data=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(data.today.data?.metrics?.map(x=>[x.label,x.value])).toEqual([['Occupancy','81.97%'],['Guests in house','3'],['Arrivals today','2'],['Departures today','1']]);expect(data.yesterday.data?.metrics?.every(x=>x.assessment.status==='NEUTRAL')).toBe(true);expect(JSON.stringify(data)).not.toContain(PRIVATE_MARKER)});
 it('House existing roster scope remains separate from Staff property-roster viewing',async()=>{const p=profileFor('Reception'),u=userFor('Reception'),house=await loadStaffOverview(p,u,{surface:'house'}),staff=await loadStaffOverview(p,u);expect(house.coverage.data?.scope).toBe('OWN');expect(house.coverage.data?.shifts.map(x=>x.id)).toEqual(['own-shift']);expect(staff.coverage.data?.scope).toBe('PROPERTY');expect(staff.coverage.data?.shifts.map(x=>x.id)).toEqual(['own-shift','other-shift'])});
 it('operational Signal descriptions are useful while raw evidence and financial markers remain absent',async()=>{const data=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(data.experience.data?.signals?.items?.[0].title).toBe('Synthetic operational concern');expect(JSON.stringify(data)).not.toContain(PRIVATE_MARKER)});
 it('House and Staff retain the same fresh but incomplete birthday evidence',async()=>{const d=dobFixture();d.birthdays.quality.status='PARTIAL';d.birthdays.quality.unresolved=2;d.birthdays.upcomingBirthdays=[];vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(d);const p=profileFor('Owner'),u=userFor('Owner'),house=await loadStaffOverview(p,u,{surface:'house'}),staff=await loadStaffOverview(p,u);expect(house.context).toEqual(staff.context);expect(house.context.data?.birthdays).toBeNull();expect(house.context.data?.birthdayEvidence?.detail).toContain('cannot establish a zero');vi.mocked(readCloudbedsDobSnapshot).mockImplementation(async()=>dobFixture())});
});

describe('category occupancy stays nonfinancial and under existing source authority',()=>{
 function cacheCategory(){const model={...overviewAccommodation(staffDate),serviceState:'OPEN' as const,asOf:staffInstant,retrievedAt:staffInstant,freshness:'CURRENT' as const};model.dorm.revenue=9876543;model.private.revenue=9876543;Object.assign(model,{financial:PRIVATE_MARKER});mocks.canonical.set('accommodation-report-v2-'+staffDate+'-'+staffDate,{data:model,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}});return model;}
 it('House progressive UI delegates only duplicate occupancy to its existing financial panels, preserving every operational section',async()=>{
  cacheCategory();const p=profileFor('Owner'),u=userFor('Owner'),legacy=await loadStaffOverview(p,u,{surface:'house',externalExperience:true});
  expect(legacy.categoryOccupancy?.today.data).toHaveLength(2);expect(mocks.domains.filter(d=>d.startsWith('accommodation-report-'))).toHaveLength(2);mocks.domains=[];
  const response=await GET(new Request('http://house.test/api/operations/staff-overview?surface=house',{headers:{accept:'application/x-ndjson'}})),frames=(await response.text()).trim().split('\n').map(line=>JSON.parse(line)),actual=frames.at(-1).value;
  expect(frames.at(-1).type).toBe('complete');expect(mocks.domains.some(d=>d.startsWith('accommodation-report-'))).toBe(false);
  const {categoryOccupancy:previousOccupancy,...previous}=legacy,{categoryOccupancy:unloadedOccupancy,...operational}=actual;expect(operational).toEqual(previous);
  expect(unloadedOccupancy.today).toMatchObject({state:'UNAVAILABLE',data:null,asOf:null});expect(previousOccupancy?.today.asOf).toBe(staffInstant);
  expect(fetch).not.toHaveBeenCalled();expect(JSON.stringify(actual)).not.toContain(PRIVATE_MARKER);
 });
 it('standalone House JSON keeps canonical occupancy values, timestamps and existing access',async()=>{
  cacheCategory();const response=await GET(new Request('http://house.test/api/operations/staff-overview?surface=house')),value=await response.json();
  expect(value.categoryOccupancy.today.data.map((r:{label:string;value:string})=>[r.label,r.value])).toEqual([['Dorm occupancy','27.87%'],['Private occupancy','42.86%']]);expect(value.categoryOccupancy.today.asOf).toBe(staffInstant);expect(mocks.domains.filter(d=>d.startsWith('accommodation-report-'))).toHaveLength(2);
 });
 it('external House occupancy ownership never suppresses Staff percentage-only coverage',async()=>{
  cacheCategory();const p=profileFor('Owner'),u=userFor('Owner'),normal=await loadStaffOverview(p,u),delegated=await loadStaffOverview(p,u,{externalCategoryOccupancy:true});
  expect(delegated).toEqual(normal);expect(delegated.categoryOccupancy?.today.data).toHaveLength(2);expect(mocks.domains.some(d=>d.startsWith('accommodation-report-'))).toBe(false);
 });
 it('House retains its existing authorized accommodation behavior',async()=>{cacheCategory();const data=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'}),rows=data.categoryOccupancy?.today.data;expect(rows?.map(r=>[r.label,r.value])).toEqual([['Dorm occupancy','27.87%'],['Private occupancy','42.86%']]);expect(data.categoryOccupancy?.today.state).toBe('CURRENT');expect(JSON.stringify(data.categoryOccupancy)).not.toMatch(/MXN|revenue|\bADR\b|\bABR\b|RevPAR|amount|currency|9876543|SYNTHETIC_FINANCIAL/i);expect(fetch).not.toHaveBeenCalled()});
 it('Owner Staff preserves occupancy through field-only reads without financial values or whole reports',async()=>{cacheCategory();vi.mocked(getSharedDocument).mockClear();const data=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(data.categoryOccupancy?.today.data?.map(r=>[r.label,r.value])).toEqual([['Dorm occupancy','27.87%'],['Private occupancy','42.86%']]);expect(mocks.domains.some(d=>/accommodation|finance|parrot/i.test(d))).toBe(false);expect(vi.mocked(getSharedDocument).mock.calls.every(([scope])=>scope!=='house'&&scope!=='tools')).toBe(true);expect(JSON.stringify(data)).not.toContain(PRIVATE_MARKER);for(const read of mocks.fieldReads)expect(read.fields).not.toContain('data.dorm.revenue')});
 it('House and Staff category values, freshness and KPI assessments remain equal with financial fields unread',async()=>{cacheCategory();const p=profileFor('Owner'),u=userFor('Owner'),house=await loadStaffOverview(p,u,{surface:'house'}),staff=await loadStaffOverview(p,u);expect(staff.categoryOccupancy).toEqual(house.categoryOccupancy)});
 it('Staff Reception sees occupancy through percentages-only reads without loading the whole financial cache',async()=>{cacheCategory();const data=await loadStaffOverview(profileFor('Reception'),userFor('Reception'));expect(data.categoryOccupancy?.today.data).toHaveLength(2);expect(mocks.domains.some(d=>d.startsWith('accommodation-report-'))).toBe(false);expect(JSON.stringify(data)).not.toContain(PRIVATE_MARKER)});
 it('House expired category confirmation stays last-confirmed and neutral',async()=>{const model=cacheCategory();model.asOf='2026-10-27T18:00:00Z';const data=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});expect(data.categoryOccupancy?.today.state).toBe('LAST_CONFIRMED');expect(data.categoryOccupancy?.today.data?.every(r=>r.assessment.status==='NEUTRAL'&&r.meta.includes('LAST CONFIRMED'))).toBe(true)});
 it('House mismatched report property never falls back to a financial value',async()=>{const model=cacheCategory();model.propertyId='other-property';const data=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});expect(data.categoryOccupancy?.today).toMatchObject({state:'UNAVAILABLE',data:null})});
});

describe('shared canonical instruments preserve safety and calendar policy',()=>{
 it('Tomorrow returns only published nonarchived programming and confirmed birthday counts',async()=>{const source=staffSourceFixture(),tools=source.tools as any;tools.calendarEvents=[{...tools.calendarEvents[0],date:'2026-10-28'}, {...tools.calendarEvents[0],id:'archived',date:'2026-10-28',briefArchive:{saved:true}}, {...tools.calendarEvents[0],id:'draft',date:'2026-10-28',status:'DRAFT'}];mocks.docs.set('tools',tools);const d=dobFixture();Object.assign(d.birthdays.upcomingBirthdays[0],{birthdayToday:false,birthdayInDays:1,birthdayDate:'2026-10-28'});vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(value.tomorrow?.data).toMatchObject({date:'2026-10-28',birthdays:1});expect(value.tomorrow?.data?.items.map(r=>r.id)).toEqual(['published-activity']);expect(JSON.stringify(value.tomorrow)).not.toMatch(/guestName|birthDate|reservationID|financial|9876543/)});
 it('missing current governed turnover linkage remains UNKNOWN with an explicit incomplete source',async()=>{const value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(value.turnoverProgress).toMatchObject({state:'INCOMPLETE',data:{stats:{ready:0,unknown:1,percent:null}}});expect(JSON.stringify(value.turnoverProgress)).not.toContain('reservationID');expect(JSON.stringify(value.turnoverProgress)).not.toContain(PRIVATE_MARKER)});
 it('the candle lights only from fresh confirmed birthday evidence and exposes aggregate coverage only',async()=>{const d=dobFixture();Object.assign(d.birthdays.upcomingBirthdays[0],{birthdayInDays:0,birthdayDate:staffDate});vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(value.context.data?.birthdayActive).toBe(true);expect(value.context.data?.dobCoverage?.expectedGuests).toBe(3);expect(JSON.stringify(value.context)).not.toMatch(/guestName|birthDate|reservationID|SYNTHETIC_FINANCIAL/)});
 it('House rollover cannot keep yesterday’s candle lit after calendar midnight',async()=>{vi.setSystemTime(new Date('2026-10-28T06:01:00Z'));const d=dobFixture();d.birthdays.confirmedAt=new Date().toISOString();Object.assign(d.birthdays.upcomingBirthdays[0],{birthdayInDays:0,birthdayDate:staffDate});vi.mocked(readCloudbedsDobSnapshot).mockResolvedValueOnce(d);const value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(value.context.data?.birthdays).toBeNull();expect(value.context.data?.birthdayEvidence?.state).toBe('UNAVAILABLE');expect(value.context.data?.birthdayActive).toBe(false)});
});

describe('Overview calendar birthdays and 07:00 operating-day contract',()=>{
 function boundary(at:string,op:string,date:string){vi.setSystemTime(new Date(at));const source=staffSourceFixture();source.house.operatingDate=op;source.today.date=date;source.today.asOf=at;source.geography.date=date;source.geography.currentMembershipKey=JSON.stringify([date,[['synthetic-in-house',3]],[]]);mocks.docs.set('house',source.house);mocks.canonical.set('pms-today',{data:source.today,sync:{syncedAt:at,ageMs:0,freshness:'LIVE'}});mocks.canonical.set('guest-nationalities-current-v6',{data:source.geography,sync:{syncedAt:at,ageMs:0,freshness:'LIVE'}});const d=dobFixture();d.date=date;d.birthdays.confirmedAt=at;Object.assign(d.birthdays.upcomingBirthdays[0],{birthdayToday:true,birthdayInDays:0,birthdayDate:date});vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(d);return d;}
 it.each([['2026-10-28T05:59:00Z','2026-10-27','2026-10-27'],['2026-10-28T06:01:00Z','2026-10-27','2026-10-28'],['2026-10-28T12:59:00Z','2026-10-27','2026-10-28'],['2026-10-28T13:00:00Z','2026-10-28','2026-10-28']])('%s keeps operating date %s and birthday date %s',async(at,op,date)=>{boundary(at,op,date);const owner=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'}),staff=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(owner.operatingDate).toBe(op);expect(owner.calendarDate).toBe(date);expect(owner.context.data).toMatchObject({birthdayDate:date,birthdays:1,birthdayActive:true,birthdaysTomorrow:0});expect(readCloudbedsDobSnapshot).toHaveBeenCalledWith(date);expect(staff.context).toEqual(owner.context);expect(owner.countries.data?.totalGuests).toBe(3);expect(owner.countries.state).toBe('CURRENT');expect(owner.countries.date).toBe(date);expect(JSON.stringify(staff)).not.toMatch(/"(?:guestName|birthDate|reservationID|currentMembershipKey|financial)"|9876543/);expect(owner.tomorrow?.data?.date).toBe(op==='2026-10-27'?'2026-10-28':'2026-10-29');expect(owner.tomorrow?.data?.birthdayDate).toBe(date==='2026-10-27'?'2026-10-28':'2026-10-29')});
 it.each([true,false])('midnight zero requires complete birthday evidence: %s',async complete=>{const d=boundary('2026-10-28T06:01:00Z','2026-10-27','2026-10-28');d.birthdays.upcomingBirthdays=[];if(!complete){d.birthdays.quality.status='PARTIAL';d.birthdays.quality.populationComplete=false}const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(complete?0:null);expect(v.context.data?.birthdayActive).toBe(false)});
 it('fresh same-calendar retained confirmation survives a failed source attempt truthfully',async()=>{const d=boundary('2026-10-28T06:01:00Z','2026-10-27','2026-10-28');d.status='FAILED';const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBe(1);expect(v.context.data?.birthdayEvidence?.state).toBe('LAST_CONFIRMED')});
 it('expired same-calendar confirmation is unavailable',async()=>{const d=boundary('2026-10-28T06:11:00Z','2026-10-27','2026-10-28');d.birthdays.confirmedAt='2026-10-28T06:00:59Z';const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBeNull();expect(v.context.data?.birthdayActive).toBe(false)});
 it('an older October 27 source arriving after midnight cannot become a current birthday',async()=>{const d=boundary('2026-10-28T06:01:00Z','2026-10-27','2026-10-28');d.date='2026-10-27';const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.context.data?.birthdays).toBeNull();expect(v.context.data?.birthdayEvidence?.detail).toContain('calendar date')});
 it.each(['date','membership','property','population'])('country %s incompatibility remains unavailable instead of mixing populations',async kind=>{boundary('2026-10-28T06:01:00Z','2026-10-27','2026-10-28');const p=mocks.canonical.get('pms-today') as any,g=mocks.canonical.get('guest-nationalities-current-v6') as any;if(kind==='date')p.data.date='2026-10-27';if(kind==='membership')g.data.currentMembershipKey=JSON.stringify(['2026-10-28',[['other-stay',3]],[]]);if(kind==='property')p.data.property.id='other-property';if(kind==='population')g.data.guestCountriesRepresented.totalGuests=2;const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.countries.data).toBeNull();expect(v.countries.state).toBe('UNAVAILABLE')});
 it('stale coherent calendar country evidence retains its source warning',async()=>{boundary('2026-10-28T06:01:00Z','2026-10-27','2026-10-28');const g=mocks.canonical.get('guest-nationalities-current-v6') as any;g.sync.ageMs=120001;g.sync.freshness='STALE';const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.countries.data?.representedGuests).toBe(3);expect(v.countries.state).toBe('LAST_CONFIRMED')});
});

 describe('Front Desk reuses the existing canonical condition without new source readers',()=>{
 it('returns identical controls and Requirements from the already-read PMS result, without financial, birthday or provider reads',async()=>{
  const profile=profileFor('Owner'),user=userFor('Owner'),pms=mocks.canonical.get('pms-today') as Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>;
  const standard=await loadStaffOverview(profile,user);vi.mocked(getCanonicalCloudbedsToday).mockClear();vi.mocked(readCloudbedsDobSnapshot).mockClear();mocks.domains=[];
  const front=await loadStaffOverview(profile,user,{conditionOnly:true,canonicalToday:pms});
  expect(front.condition).toEqual(standard.condition);expect(front.priorities).toEqual(standard.priorities);expect(getCanonicalCloudbedsToday).not.toHaveBeenCalled();expect(readCloudbedsDobSnapshot).not.toHaveBeenCalled();expect(mocks.domains).toEqual(['guest-journeys-rolling-30-v1']);
 });
 });

 it('House retains its existing guest/moments capability boundary for birthday names',async()=>{
  vi.mocked(readCloudbedsDobSnapshot).mockReset().mockImplementation(async()=>dobFixture());const allowed=await loadStaffOverview(profileFor('Reception'),userFor('Reception'),{surface:'house'});expect(allowed.context.data?.birthdayNames).toEqual(['Synthetic Birthday Guest']);
  const base=profileFor('Reception'),profile={...base,permissions:base.permissions==='ALL'?[]:base.permissions.filter(p=>p!=='GUEST_MOMENTS_VIEW')};
  const denied=await loadStaffOverview(profile,userFor('Reception'),{surface:'house'});expect(JSON.stringify(denied)).not.toContain('Synthetic Birthday Guest');expect(denied.context.data?.birthdayNames).toBeUndefined();
 });

describe('House map across the independent PMS calendar and operating dates',()=>{
 function mapFixture(){
  const stamp='2026-11-04T08:30:00.000Z';vi.setSystemTime(new Date(stamp));
  const f=staffSourceFixture();f.house.operatingDate='2026-11-03';f.today.date='2026-11-04';f.today.asOf=stamp;
  f.today.housekeeping=apapacho.rooms.map((room,i)=>({...f.today.housekeeping[0],roomID:'synthetic-'+room.id,roomName:room.id.replace('room-','')+' - bed 1',roomOccupied:i%3===0,occupancyState:i%3===0?'OCCUPIED':'VACANT',roomCondition:'clean',roomBlocked:i===5}));
  mocks.docs.set('house',f.house);mocks.docs.set('tools',f.tools);mocks.docs.set('housekeeping-2026-11-03',{sentinel:'original House work'});mocks.docs.set('housekeeping-2026-11-04',{sentinel:'different-day work'});
  mocks.canonical.set('pms-today',{data:f.today,sync:{syncedAt:stamp,ageMs:0,freshness:'LIVE'}});vi.mocked(getSharedDocument).mockClear();
  return f;
 }
 it.each(['house','staff'] as const)('%s retains all 27 physical room tiles without borrowing dated work',async surface=>{
  const f=mapFixture(),before=JSON.stringify([...mocks.docs]);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});
  if(surface==='house'&&process.env.HOUSE_MAP_EVIDENCE_FILE)writeFileSync(process.env.HOUSE_MAP_EVIDENCE_FILE,JSON.stringify(v,null,2));
  expect(v.map.data).toHaveLength(27);expect(v.map.asOf).toBe(f.today.asOf);expect(v.map.data?.find(r=>r.room.id==='room-1')?.status).toBe('OCCUPIED');
  expect(v.map.data?.find(r=>r.room.id==='room-6')?.status).toBe('BLOCKED');expect(v.map.data?.find(r=>r.room.id==='room-2')?.status).toBe('VACANT');
  expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false);expect(v.map.data?.find(r=>r.room.id==='room-2')?.readinessLabel).toMatch(/unavailable/i);
  expect(getSharedDocument).toHaveBeenCalledWith('housekeeping-2026-11-03');expect(getSharedDocument).not.toHaveBeenCalledWith('housekeeping-2026-11-04');expect(v.inspections?.date).toBe('2026-11-03');expect(v.inspections?.awaiting.data).toBeNull();expect(v.today.data).toBeNull();expect(v.turnoverProgress?.data).toBeNull();expect(JSON.stringify([...mocks.docs])).toBe(before);expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps all room tiles visible as unknown when the physical source read is unavailable',async()=>{
  mapFixture();mocks.canonical.delete('pms-today');const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));
  expect(v.map.data).toHaveLength(27);expect(v.map.state).toBe('UNAVAILABLE');expect(v.map.asOf).toBeNull();expect(v.map.data?.every(r=>r.status==='UNKNOWN'&&r.readiness==='UNKNOWN')).toBe(true);
 });
 it('shows one inventory notice on a whole-source outage',()=>{
  mocks.renderPermissions=['STAFF_OVERVIEW_VIEW','HOUSE_MAP_VIEW'];
  const html=renderToStaticMarkup(React.createElement(OverviewOperationalSurface,{data:undefined,source:{state:'UNAVAILABLE',value:null} as never,weather:{state:'UNAVAILABLE',value:null} as never}));
  expect(html).not.toContain('data-room-id=');expect(html.match(/Current unit evidence is unconfirmed/g)).toHaveLength(1);
 });
 it.each(['house','staff'] as const)('%s respects midnight and the existing 07:00 House rollover',async surface=>{
  for(const [at,houseDate,calendar] of [['2026-11-04T05:59:59Z','2026-11-03','2026-11-03'],['2026-11-04T06:00:01Z','2026-11-03','2026-11-04'],['2026-11-04T12:59:59Z','2026-11-03','2026-11-04'],['2026-11-04T13:00:00Z','2026-11-04','2026-11-04']]){
   const f=mapFixture();vi.setSystemTime(new Date(at));expect(operatingDateFor(new Date(at))).toBe(houseDate);f.house.operatingDate=houseDate;f.today.date=calendar;f.today.asOf=at;mocks.canonical.set('pms-today',{data:f.today,sync:{syncedAt:at,ageMs:0,freshness:'LIVE'}});vi.mocked(getSharedDocument).mockClear();
   const before=JSON.stringify([...mocks.docs]),v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(v.operatingDate).toBe(houseDate);expect(v.map.date).toBe(calendar);expect(v.map.asOf).toBe(at);expect(v.map.data).toHaveLength(27);expect(v.map.data?.find(r=>r.room.id==='room-1')?.status).toBe('OCCUPIED');expect(v.map.data?.find(r=>r.room.id==='room-6')?.status).toBe('BLOCKED');
   if(houseDate!==calendar){expect(v.map.readinessUnavailable).toBe(true);expect(getSharedDocument).toHaveBeenCalledWith('housekeeping-'+houseDate);expect(getSharedDocument).not.toHaveBeenCalledWith('housekeeping-'+calendar);expect(v.inspections?.date).toBe(houseDate);expect(v.inspections?.awaiting.data).toBeNull()}else expect(getSharedDocument).toHaveBeenCalledWith('housekeeping-'+houseDate);
   expect(JSON.stringify([...mocks.docs])).toBe(before);expect(fetch).not.toHaveBeenCalled();
  }
 });
 it.each(['failed','stale','expired','future','wrong-property','wrong-date','incomplete'] as const)('%s physical evidence never fabricates readiness or drops geometry',async kind=>{
  const f=mapFixture(),p=mocks.canonical.get('pms-today') as {data:typeof f.today;sync:{syncedAt:string;ageMs:number;freshness:string}};
  if(kind==='failed')vi.mocked(getCanonicalCloudbedsToday).mockRejectedValueOnce(new Error('Synthetic unavailable'));
  if(kind==='stale'){p.sync.freshness='STALE';p.sync.ageMs=40_000;p.sync.syncedAt='2026-11-04T08:29:20Z'}
  if(kind==='expired')p.sync.syncedAt='2026-11-04T08:14:59Z';if(kind==='future')p.sync.syncedAt='2026-11-04T08:31:00Z';if(kind==='wrong-property')p.data.property.id='OTHER';if(kind==='wrong-date')p.data.date='2026-11-05';if(kind==='incomplete')p.data.counts.housekeepingAvailable=false;
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.map.data).toHaveLength(27);expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false);
  if(kind==='stale'){expect(v.map.state).toBe('LAST_CONFIRMED');expect(v.map.asOf).toBe(p.sync.syncedAt);expect(v.map.data?.find(r=>r.room.id==='room-1')?.status).toBe('OCCUPIED')}else{expect(v.map.state).toBe('UNAVAILABLE');expect(v.map.asOf).toBeNull();expect(v.map.data?.every(r=>r.status==='UNKNOWN')).toBe(true)}
 });
 it('accepts a newer physical source after refresh without altering operational records',async()=>{
  const f=mapFixture(),before=JSON.stringify([...mocks.docs]);let v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.map.data?.find(r=>r.room.id==='room-1')?.status).toBe('OCCUPIED');
  f.today.housekeeping[0]={...f.today.housekeeping[0],roomOccupied:false,occupancyState:'VACANT'};const p=mocks.canonical.get('pms-today') as {sync:{syncedAt:string}};vi.setSystemTime(new Date('2026-11-04T08:30:10Z'));p.sync.syncedAt='2026-11-04T08:30:10Z';v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.map.data?.find(r=>r.room.id==='room-1')?.status).toBe('VACANT');expect(v.map.asOf).toBe(p.sync.syncedAt);expect(JSON.stringify([...mocks.docs])).toBe(before);
 });
 it('Staff map viewing follows page admission while property denial remains enforced',async()=>{
  mapFixture();const p={...profileFor('Owner'),permissions:['STAFF_OVERVIEW_VIEW','FRONT_DESK_VIEW'] as AccessProfile['permissions']};expect((await loadStaffOverview(p,userFor('Owner'))).map.state).not.toBe('RESTRICTED');
  vi.mocked(getCanonicalCloudbedsToday).mockClear();await expect(loadStaffOverview({...profileFor('Owner'),properties:['OTHER']},userFor('Owner'))).rejects.toThrow('Overview access required');expect(getCanonicalCloudbedsToday).not.toHaveBeenCalled();
 });
 it('Staff page admission authorizes the operational PMS/map read without changing the profile',async()=>{
  mapFixture();vi.mocked(getCanonicalCloudbedsToday).mockClear();const p={...profileFor('Owner'),permissions:['STAFF_OVERVIEW_VIEW','HOUSE_MAP_VIEW'] as AccessProfile['permissions']},before=structuredClone(p);const v=await loadStaffOverview(p,userFor('Owner'));expect(v.map.data).toHaveLength(27);expect(getCanonicalCloudbedsToday).toHaveBeenCalledOnce();expect(p).toEqual(before);
 });
});

describe('current PMS availability is independent of the House operating-date join',()=>{
 const op='2026-11-02',calendar='2026-11-03',confirmed='2026-11-03T08:39:46.066Z';
 function mismatch(at='2026-11-03T08:39:50.000Z'){
  vi.setSystemTime(new Date(at));
  const f=staffSourceFixture();f.house.operatingDate=op;f.today.date=calendar;f.today.asOf=confirmed;
  Object.assign(f.house,{guestCases:[{id:'synthetic-block',status:'OPEN',blockedUnitIds:['cb-24-1']}]});
  for(const e of f.tools.calendarEvents||[])e.date=op;
  for(const a of f.tools.scheduleAssignments||[])a.date=op;
  mocks.docs.set('house',f.house);mocks.docs.set('tools',f.tools);
  mocks.docs.set('housekeeping-'+op,{sentinel:'prior operating-day work',status:'VERIFIED'});
  mocks.docs.set('housekeeping-'+calendar,{sentinel:'different-date work',status:'SUBMITTED'});
  const pms={data:f.today,sync:{syncedAt:confirmed,ageMs:3934,freshness:'LIVE'}};
  mocks.canonical.set('pms-today',pms);vi.mocked(getSharedDocument).mockClear();vi.mocked(getCurrentRequirementPopulation).mockClear();vi.mocked(getCanonicalCloudbedsToday).mockClear();
  return pms;
 }
 const card=(v:Awaited<ReturnType<typeof loadStaffOverview>>)=>renderToStaticMarkup(React.createElement(HouseConditionCard,{condition:v.condition,priorities:v.priorities}));
 it.each(['house','staff','front-desk'] as const)('%s retains the genuine current PMS confirmation and event warning during incomplete coverage',async surface=>{
  const pms=mismatch(),v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),surface==='front-desk'?{conditionOnly:true,canonicalToday:pms as never}:{surface});
  if(surface==='house'&&process.env.PMS_DATE_EVIDENCE_FILE)writeFileSync(process.env.PMS_DATE_EVIDENCE_FILE,JSON.stringify({operatingDate:v.operatingDate,asOf:v.asOf,condition:v.condition,priorities:v.priorities},null,2));
  expect(v.operatingDate).toBe(op);expect(v.calendarDate).toBe(calendar);
  expect(v.condition.data?.controls?.pmsStatus).toBe('LIVE');expect(v.condition.asOf).toBe(confirmed);expect(v.condition.asOf).not.toBe(v.asOf);
  expect(v.condition.state).toBe('CURRENT');expect(v.condition.data?.condition).toBe('INCOMPLETE');expect(v.condition.data?.controls?.blockedBeds).toBe(1);
  expect(v.condition.source).toContain('PMS service date '+calendar);expect(v.condition.source).toContain('House operating date '+op);
  const html=card(v);expect(html).toContain(controlStyles.ringClear);expect(html).toContain('control state WATCH');expect(html).toContain('House health unconfirmed');
  if(surface==='front-desk')expect(getCanonicalCloudbedsToday).not.toHaveBeenCalled();else{expect(getCanonicalCloudbedsToday).toHaveBeenCalledTimes(1);expect(getCanonicalCloudbedsToday).toHaveBeenCalledWith()}
  expect(fetch).not.toHaveBeenCalled();
 });
 it('does not join either dated work document, room moves or current PMS stay refs into the other House day',async()=>{
  mismatch();const before=JSON.stringify([...mocks.docs]);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));
  expect(getSharedDocument).toHaveBeenCalledWith('housekeeping-'+op);expect(getSharedDocument).not.toHaveBeenCalledWith('housekeeping-'+calendar);expect(v.inspections?.date).toBe(op);expect(v.inspections?.awaiting.data).toBeNull();
  expect(v.context.data?.turnovers).toBeNull();expect(v.context.data?.awaitingVerification).toBeNull();expect(v.map.data).toHaveLength(27);expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false);expect(v.turnoverProgress?.data).toBeNull();expect(v.today.data).toBeNull();
  expect(v.context.data?.turnoverEvidence?.asOf).toBeNull();expect(v.map.asOf).toBe(confirmed);expect(v.today.asOf).toBeNull();
  expect(getCurrentRequirementPopulation).toHaveBeenCalledWith(expect.objectContaining({today:null,queue:null,workDocument:null}));
  expect(v.programming.data?.map(e=>e.id)).toEqual(['published-activity']);expect(v.coverage.date).toBe(calendar);expect(v.coverage.data?.shifts).toEqual([]);
  expect(JSON.stringify([...mocks.docs])).toBe(before);
 });
 it.each([['2026-11-03T05:59:59Z',op,op],['2026-11-03T06:00:01Z',op,calendar],['2026-11-03T12:59:59Z',op,calendar],['2026-11-03T13:00:00Z',calendar,calendar]])('%s preserves the selected House day %s separately from PMS %s',async(at,houseDate,pmsDate)=>{
  const p=mismatch(at);(mocks.docs.get('house') as {operatingDate:string}).operatingDate=houseDate;p.data.date=pmsDate;p.data.asOf=at;p.sync.syncedAt=at;p.sync.ageMs=0;
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.operatingDate).toBe(houseDate);expect(v.condition.data?.controls?.pmsStatus).toBe('LIVE');expect(v.condition.asOf).toBe(at);
  if(houseDate===pmsDate){expect(getSharedDocument).toHaveBeenCalledWith('housekeeping-'+houseDate);expect(v.today.data?.date).toBe(houseDate)}else expect(v.today.data).toBeNull();
  expect((mocks.docs.get('house') as {operatingDate:string}).operatingDate).toBe(houseDate);
 });
 it('keeps a real stale confirmation LAST_CONFIRMED without changing its timestamp',async()=>{
  const p=mismatch();p.sync.freshness='STALE';p.sync.ageMs=40_000;
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.state).toBe('LAST_CONFIRMED');expect(v.condition.asOf).toBe(confirmed);expect(card(v)).toContain(controlStyles.ringClear);
 });
 it('keeps the all-clear control ring green without claiming the whole house is stable',async()=>{
  mismatch();Object.assign(mocks.docs.get('house') as object,{guestCases:[],eventPreflight:{}});
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.data?.controls?.pmsStatus).toBe('LIVE');expect(v.condition.data?.tone).toBe('CLEAR');expect(v.condition.data?.condition).toBe('INCOMPLETE');expect(card(v)).toContain(controlStyles.ringClear);expect(card(v)).not.toContain('House stable');expect(card(v)).toContain('100 percent as of');expect(card(v)).not.toContain(controlStyles.ringUnknown);
 });
 it('shows the 90 percent score in green while keeping the WATCH warning',async()=>{
  mismatch();Object.assign(mocks.docs.get('house') as object,{guestCases:[]});
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.data?.tone).toBe('WATCH');expect(card(v)).toContain(controlStyles.ringClear);expect(card(v)).not.toContain(controlStyles.ringCritical);expect(card(v)).toContain('90 percent');
 });
 it('expires at the original fifteen-minute source boundary despite a cached age field',async()=>{
  mismatch();vi.setSystemTime(new Date(Date.parse(confirmed)+900_000));let v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.asOf).toBe(confirmed);expect(card(v)).toContain(controlStyles.ringClear);expect(card(v)).toContain('control state WATCH');
  vi.setSystemTime(new Date(Date.parse(confirmed)+900_001));v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.state).toBe('UNAVAILABLE');expect(v.condition.asOf).toBeNull();expect(card(v)).toContain(controlStyles.ringUnknown);
 });
 it.each(['property','old-date','future-date','invalid-time','future-time','negative-age','expired-age'] as const)('rejects %s instead of manufacturing a confirmation',async kind=>{
  const p=mismatch();if(kind==='property')p.data.property.id='other';if(kind==='old-date')p.data.date='2026-11-01';if(kind==='future-date')p.data.date='2026-11-04';if(kind==='invalid-time')p.sync.syncedAt='invalid';if(kind==='future-time')p.sync.syncedAt='2026-11-03T08:40:00Z';if(kind==='negative-age')p.sync.ageMs=-1;if(kind==='expired-age')p.sync.ageMs=900_001;
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.condition.state).toBe('UNAVAILABLE');expect(v.condition.asOf).toBeNull();expect(card(v)).toContain(controlStyles.ringUnknown);
 });
 it.each(positions)('%s retains operational card visibility, property admission and private-field exclusion through midnight',async role=>{
  mismatch();const profile=profileFor(role),v=await loadStaffOverview(profile,userFor(role));expect(v.condition.state).not.toBe('RESTRICTED');
  expect(JSON.stringify(v)).not.toContain(PRIVATE_MARKER);expect(fetch).not.toHaveBeenCalled();
 });
});

describe('saved Overview read graph and progressive authorization',()=>{
 it('delivers planning before a slow PMS source and PMS facts before a slow DOB source',async()=>{
  const pms=mocks.canonical.get('pms-today') as Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>;
  let releasePms!:(value:Awaited<ReturnType<typeof getCanonicalCloudbedsToday>>)=>void,releaseDob!:(value:Awaited<ReturnType<typeof readCloudbedsDobSnapshot>>)=>void;
  vi.mocked(getCanonicalCloudbedsToday).mockReturnValueOnce(new Promise(resolve=>releasePms=resolve));
  vi.mocked(readCloudbedsDobSnapshot).mockReturnValueOnce(new Promise(resolve=>releaseDob=resolve));
  const frames:Awaited<ReturnType<typeof loadStaffOverview>>[]=[];let finished=false;
  const reading=loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house',externalExperience:true,onCore:async value=>{frames.push(value)}}).then(v=>{finished=true;return v});
  await vi.waitFor(()=>expect(frames.some(v=>v.programming.data?.some(e=>e.id==='published-activity'))).toBe(true));
  expect(frames[0].pendingSections).toContain('today');expect(frames[0].programming.asOf).toBe(staffInstant);expect(finished).toBe(false);
  releasePms(pms);await vi.waitFor(()=>expect(frames.some(v=>v.today.data?.guests===3)).toBe(true));
  expect(frames.find(v=>v.today.data)?.today.asOf).toBe(staffInstant);expect(finished).toBe(false);
  releaseDob(dobFixture());const result=await reading;expect(result.pendingSections).toBeUndefined();expect(result.coverage.data?.shifts).toHaveLength(2);expect(JSON.stringify(frames)).not.toContain(PRIVATE_MARKER);
 });
 it('House display avoids its redundant Three S/reputation model, while legacy JSON keeps the existing contract',async()=>{
  vi.mocked(readHostelworldReputation).mockClear();await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house',externalExperience:true});
  expect(getThreeSOverview).not.toHaveBeenCalled();expect(readHostelworldReputation).not.toHaveBeenCalled();
  expect(mocks.fieldReads.some(r=>r.scope==='tools')).toBe(true);for(const row of mocks.fieldReads)expect(row.fields.join(',')).not.toMatch(/eventPlans|eventResults|payments|auditTrail/);
  const legacy=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});expect(getThreeSOverview).toHaveBeenCalledTimes(1);expect(readHostelworldReputation).toHaveBeenCalledTimes(1);expect(legacy.experience.data?.reputation?.hostelworld?.rating).toBe(9.2);
 });
 it('streams all four Staff concerns without financial or private evidence and keeps its legacy final projection',async()=>{
  mocks.model=allFourSignalFixture();const expected=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));
  const response=await GET(new Request('http://house.test/api/operations/staff-overview',{headers:{accept:'application/x-ndjson'}})),text=await response.text(),frames=text.trim().split('\n').map(line=>JSON.parse(line));
  expect(response.status).toBe(200);expect(response.headers.get('content-type')).toContain('application/x-ndjson');expect(frames.filter(r=>r.type==='sections')).toHaveLength(2);expect(frames.at(-1).type).toBe('complete');expect(frames.at(-1).value).toEqual(expected);expect(frames.at(-1).value.experience.data.signals.active).toBe(4);expect(text).not.toMatch(new RegExp(PRIVATE_MARKER+'|'+SIGNAL_PRIVATE+'|payments|cashRequests|birthDate|evidence_json'));
 });
 it('withholds progressive frames if the authenticated identity changes during the saved read',async()=>{
  mocks.afterAuth={profile:profileFor('Owner'),user:{...userFor('Owner'),id:'different-authenticated-user'}};
  const response=await GET(new Request('http://house.test/api/operations/staff-overview?surface=house',{headers:{accept:'application/x-ndjson'}})),text=await response.text(),frames=text.trim().split('\n').map(line=>JSON.parse(line));
  expect(frames).toEqual([{type:'error',status:403,error:expect.any(String)}]);expect(text).not.toContain('Synthetic Karaoke');
 });
});


it.each(['house','staff'] as const)('uses the CDMX calendar day for %s staffing before 07:00 while preserving the House operating day and Calendar programming',async surface=>{
 vi.setSystemTime(new Date('2026-10-28T06:00:00-06:00'));
 const fixture=staffSourceFixture(),tools=fixture.tools,old=tools.scheduleAssignments![0];
 tools.scheduleAssignments=[{...old,id:'previous-day',date:'2026-10-27',start:'12:00',end:'20:00'},{...old,id:'overnight-touching',date:'2026-10-27',start:'23:00',end:'07:00',endDate:'2026-10-28'},{...old,id:'midnight-zero-overlap',date:'2026-10-27',start:'22:00',end:'00:00',endDate:'2026-10-28'},{...old,id:'calendar-day',date:'2026-10-28',start:'12:00',end:'20:00'}];mocks.docs.set('tools',tools);
 const before=structuredClone(tools),cores:import('@/domain/staff-overview').StaffOverview[]=[];
 const value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface,onCore:async v=>{cores.push(v)}});
 for(const v of [value,...cores.filter(v=>!v.pendingSections?.includes('coverage'))]){
  expect(v.operatingDate).toBe('2026-10-27');expect(v.coverage.date).toBe('2026-10-28');expect(v.coverage.data?.shifts.map(r=>r.id).sort()).toEqual(['overnight-touching','calendar-day'].sort());expect(v.programming.data?.map(r=>r.id)).toContain('published-activity');
 }
 expect(tools).toEqual(before);expect(fetch).not.toHaveBeenCalled();
});

it.each(['house','staff'] as const)('%s read model rejects cached pre-clear submission while keeping canonical work/evidence unchanged',async surface=>{const records={['turnover-'+staffDate+'-cb-24-1']:{status:'SUBMITTED',evidence:[],updatedAt:new Date(Date.parse(staffInstant)-1000).toISOString()}};mocks.docs.set('housekeeping-'+staffDate,records);const house=mocks.docs.get('house') as any;house.guestCases.push({id:'SYN-CLEAR',status:'RESOLVED',roomId:'room-24',location:'Room 24 Bed 1',time:staffInstant,detail:'Synthetic',cleaningObstruction:{propertyId:staffProperty,unitId:'cb-24-1',workId:Object.keys(records)[0],requirementId:'SYN-REQ',operatingDate:staffDate,reason:'GUEST_BELONGINGS',version:3,history:[{action:'REPORT',at:staffInstant,actorName:'Synthetic'},{action:'CLEAR',at:staffInstant,actorName:'Synthetic',note:'Physical obstruction removed'}]}});const before=structuredClone(records);const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface});expect(v.context.data?.awaitingVerification).toBe(0);expect(v.map.data?.some(r=>r.readiness==='READY')).toBe(false);expect(mocks.docs.get('housekeeping-'+staffDate)).toEqual(before);});

describe('saved inspections are not manufactured as new training tasks',()=>{
 it.each(['house','staff'] as const)('%s preserves canonical verified work across the 30s display boundary and duplicate history',async surface=>{
  const date='2026-12-02',now=Date.parse(date+'T19:31:00Z');vi.setSystemTime(now);
  const f=JSON.parse(JSON.stringify(staffSourceFixture()).replaceAll(staffDate,date).replaceAll('2026-10-29','2026-12-04'));
  f.today.arrivals=[];f.today.inHouse=[];mocks.docs.set('house',f.house);mocks.docs.set('tools',f.tools);
  const id='turnover-'+date+'-cb-24-1',current={id:'canonical',propertyId:staffProperty,source:'CLOUDBEDS',sourceRef:id,status:'VERIFIED',policy:{standardId:'std-cloudbeds-turnover',standardVersion:1}},old={...current,id:'superseded',status:'SUPERSEDED'};
  const saved={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedAt:date+'T19:30:00Z',acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',date+'T19:30:00Z')};mocks.docs.set('housekeeping-'+date,{[id]:saved});
  for(const age of [0,30000,30001,60000,300000,300001])for(const oldFirst of [true,false]){
   const at=new Date(now-age).toISOString();f.today.asOf=at;mocks.canonical.set('pms-today',{data:f.today,sync:{syncedAt:at,ageMs:age,freshness:'LIVE'}});
   vi.mocked(getCurrentRequirementPopulation).mockResolvedValueOnce({current:[],retainedRequirements:oldFirst?[old,current]:[current,old],sourceEstablished:true} as any);
   const before=JSON.stringify([...mocks.docs]),value=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface}),room=value.map.data!.find(r=>r.room.id==='room-24')!;
   expect(room.readinessLabel).not.toContain('awaiting inspection');expect(room.readiness).toBe(age<=300000?'READY':'UNKNOWN');expect(value.map.asOf).toBe(at);expect(value.map.state).toBe(age<=30000?'CURRENT':'LAST_CONFIRMED');expect(JSON.stringify([...mocks.docs])).toBe(before);
  }
 });
});


describe('Overview daily inspection facts remain separate from current turnover',()=>{
 function savedDay(){
  const pms=(mocks.canonical.get('pms-today') as any).data;pms.departures=[];pms.arrivals=[];
  for(const unit of pms.housekeeping){unit.roomOccupied=true;unit.occupancyState='OCCUPIED';unit.roomCondition='clean';}
  const saved={status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',staffInstant)};
  mocks.docs.set('housekeeping-'+staffDate,Object.fromEntries(Array.from({length:14},(_,n)=>['turnover-'+staffDate+'-saved-'+n,structuredClone(saved)])));
 }
 it.each(['Owner','Reception'] as const)('%s reads fourteen saved inspections and a separate empty current queue without another work read',async role=>{
  savedDay();vi.mocked(getSharedDocument).mockClear();const before=JSON.stringify([...mocks.docs]);
  const v=await loadStaffOverview(profileFor(role),userFor(role));
  expect(v.inspections).toMatchObject({date:staffDate,completed:{state:'CURRENT',data:14,asOf:staffInstant},awaiting:{state:'CURRENT',data:0}});
  expect(vi.mocked(getSharedDocument).mock.calls.filter(([scope])=>scope==='housekeeping-'+staffDate)).toHaveLength(1);
  expect(JSON.stringify([...mocks.docs])).toBe(before);expect(JSON.stringify(v.inspections)).not.toContain('Synthetic inspector');expect(fetch).not.toHaveBeenCalled();
 });
 it('preserves the original queue clock instead of extending its lease with a later confirmation',async()=>{
  savedDay();const source=mocks.canonical.get('pms-today') as any;const original=new Date(Date.parse(staffInstant)-240000).toISOString();source.data.asOf=original;source.sync.syncedAt=staffInstant;source.sync.ageMs=0;
  const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));
  expect(v.inspections?.awaiting).toMatchObject({state:'CURRENT',data:0,asOf:original});expect(v.inspections?.completed.asOf).toBe(staffInstant);
  vi.setSystemTime(Date.parse(original)+300001);const html=renderToStaticMarkup(React.createElement(TurnoverProgressCard,{stats:{total:0,waiting:0,cleaning:0,inspection:0,ready:0,atRisk:0,sameDay:0,percent:null},sourceState:'CURRENT',inspections:v.inspections,inspectionDate:staffDate}));
  expect(html).toContain('14 inspections completed today');expect(html).toContain('Awaiting inspection count unconfirmed');expect(html).not.toContain('No beds awaiting inspection');
 });
 it('renders the actual Overview inspection-only card instead of the contradictory turnover denominator',async()=>{
  savedDay();const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});
  const html=renderToStaticMarkup(React.createElement(TurnoverProgressCard,{stats:{total:4,waiting:2,cleaning:0,inspection:0,ready:2,atRisk:0,sameDay:0,percent:50},sourceState:'CURRENT',date:staffDate,inspectionDate:staffDate,inspections:v.inspections}));
  expect(html).toContain('14 inspections completed today');expect(html).toContain('No beds awaiting inspection');expect(html).toContain('Today · Bed inspections');expect(html).not.toContain('Housekeeping');expect(html).not.toContain('2 / 4 READY');expect(html).not.toContain('progressbar');
 });
 it('keeps saved inspections when the PMS queue is absent, without joining that work into physical readiness',async()=>{
  savedDay();mocks.canonical.delete('pms-today');const v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));
  expect(v.inspections?.completed.data).toBe(14);expect(v.inspections?.awaiting).toMatchObject({state:'UNAVAILABLE',data:null});
  expect(v.turnoverProgress?.data).toBeNull();expect(v.map.data?.some(row=>row.readiness==='READY')).toBe(false);
  expect(getCurrentRequirementPopulation).toHaveBeenCalledWith(expect.objectContaining({today:null,queue:null,workDocument:null}));
 });
 it('work failure is unavailable, whereas an authorized absent document confirms zero saved inspections',async()=>{
  savedDay();mocks.failScopes.add('housekeeping-'+staffDate);let v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.inspections?.completed).toMatchObject({state:'UNAVAILABLE',data:null});expect(v.inspections?.awaiting.data).toBeNull();
  mocks.failScopes.clear();mocks.docs.delete('housekeeping-'+staffDate);v=await loadStaffOverview(profileFor('Owner'),userFor('Owner'));expect(v.inspections?.completed).toMatchObject({state:'CURRENT',data:0,asOf:null});
 });
 it('does not expose counts without the existing turnover grant',async()=>{
  savedDay();const profile={...profileFor('Owner'),permissions:['HOUSE_OVERVIEW_VIEW'] as AccessProfile['permissions']};const v=await loadStaffOverview(profile,userFor('Owner'),{surface:'house'});
  expect(v.inspections?.completed).toMatchObject({state:'RESTRICTED',data:null});expect(v.inspections?.awaiting).toMatchObject({state:'RESTRICTED',data:null});
 });
});

it('projects only dated historical totals on a cold outage read, leaving live controls and bed actions unconfirmed',async()=>{
 const asOf='2026-10-27T17:35:00.000Z';
 const rows=[dobGuest('one','1990-01-01',{checkIn:staffDate,checkOut:'2026-10-29'}),dobGuest('two',null,{checkIn:staffDate,checkOut:'2026-10-29'})];
 const data=staffSourceFixture().today;
 Object.assign(data,{source:'cloudbeds',asOf,inHouse:dobToday(rows,0,asOf,staffDate).inHouse.map(stay=>({...stay,assignedRooms:[]}))});
 data.counts.inHouseGuests=2;
 const saved={schemaVersion:1,domain:'pms-today',propertyId:staffProperty,source:'CLOUDBEDS_PMS',serviceDate:staffDate,syncedAt:asOf,data};
 mocks.docs.set('canonical:'+staffProperty+':pms-today',saved);
 vi.mocked(readCloudbedsDobSnapshot).mockResolvedValue(dobSnapshot(rows,{complete:false,stamp:asOf,serviceDate:staffDate}));
 const load=()=>loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house',canonicalToday:null});
 const view=await load(),context=view.context.data!;
 expect(context.historicalDob).toMatchObject({expectedGuests:2,dobKnown:1,dobUnknown:1,populationAsOf:asOf});
 expect(context.historicalTurnover).toMatchObject({asOf,date:staffDate,count:expect.any(Number)});
 expect(context.dobCoverage).toBeUndefined();
 expect(context.turnovers).toBeNull();
 expect(context.awaitingVerification).toBeNull();
 expect(view.condition.state).toBe('UNAVAILABLE');
 expect(view.map.data?.some(row=>row.readiness==='READY')).toBeFalsy();
 expect(JSON.stringify(context.historicalDob)).not.toMatch(/reservationID|guestName|guestID|birthDate/);
 const limited=await loadStaffOverview({...profileFor('Reception'),permissions:['HOUSE_OVERVIEW_VIEW','TODAY_CONTEXT_VIEW']},userFor('Reception'),{surface:'house',canonicalToday:null});
 expect(limited.context.data?.historicalTurnover).toBeUndefined();
 expect(limited.context.data?.historicalDob).toBeUndefined();
 for(const patch of [{propertyId:'other'},{domain:'other'},{serviceDate:'2026-10-26'},{syncedAt:staffInstant}]){
  mocks.docs.set('canonical:'+staffProperty+':pms-today',{...saved,...patch});
  const result=await load();
  expect(result.context.data?.historicalDob).toBeUndefined();
  expect(result.context.data?.historicalTurnover).toBeUndefined();
 }
 mocks.docs.set('canonical:'+staffProperty+':pms-today',saved);
 const recovered=await loadStaffOverview(profileFor('Owner'),userFor('Owner'),{surface:'house'});
 expect(recovered.context.data?.historicalDob).toBeUndefined();
 expect(recovered.context.data?.historicalTurnover).toBeUndefined();
 expect(recovered.context.data?.turnovers).toEqual(expect.any(Number));
});
