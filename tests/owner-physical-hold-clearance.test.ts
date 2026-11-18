import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import type {GuestCase} from '@/domain/types';
import type {StoredUser} from '@/server/house-store';
import {masterAccessProfile,type AccessProfile} from '@/config/access/permissions';
import {roomMoveHoldFingerprint,HOLD_CLEARANCE_MEANING} from '@/domain/room-move-hold-clearance';
import {openBedBlockUnitIds,activeBedDiscrepancies} from '@/domain/front-desk-controls';
import {measureHouseControl} from '@/domain/house-control';
import {assertPhysicalHoldClearanceDelta} from '@/server/room-move-hold-delta';
import {assertRoomMoveProofPreserved} from '@/server/room-move-proof-protection';
import {applyGuestRecoveryAction} from '@/domain/guest-recovery';
import type {OperationalEvent} from '@/server/binding-store';
const store=vi.hoisted(()=>({house:null as any,pms:null as any,events:[] as OperationalEvent[],commits:0,mode:'',readDelay:0}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:vi.fn(async()=>structuredClone(store.house)),commitRoomMoveHoldClearance:vi.fn(async(writes:any[],actor:string,event:OperationalEvent)=>{
 if(store.mode==='conflict')return{ok:false};
 if(store.mode==='audit-failure')throw Error('synthetic atomic transaction failed before commit');
 expect(writes).toHaveLength(2);expect(writes[1].assertOnly).toBe(true);expect(writes[1].expectedRevision).toBe(store.pms.sync.revision);
 assertPhysicalHoldClearanceDelta(store.house.state,writes[0].state,event,{actorUserId:'synthetic-owner',actorName:actor,actorRole:'Owner',actorUserCode:'SYNTHETIC'});
 store.house={...store.house,revision:store.house.revision+1,state:structuredClone(writes[0].state)};store.events.push(structuredClone(event));store.commits++;
 if(store.mode==='lost-response')throw Error('synthetic response lost after commit');return{ok:true};
})}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:vi.fn(async()=>{if(store.readDelay)vi.setSystemTime(new Date(Date.now()+store.readDelay));return structuredClone(store.pms);})}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:vi.fn(async()=>store.events)}));
vi.mock('@/config/integrations/cloudbeds-apapacho',()=>({mapCloudbedsUnit:(unit:string)=>({houseRoomId:`room-${unit.split('-')[1]}`,confidence:'EXACT_ID'})}));
import {clearOwnerPhysicalHolds,readOwnerPhysicalHolds,type HoldClearanceCommand} from '@/server/room-move-hold-clearance';
const now='2026-11-18T16:00:00.000Z',property='8335835769864192';
const owner:StoredUser={id:'synthetic-owner',userCode:'SYNTHETIC',displayName:'Synthetic Owner',role:'Owner',active:true,createdAt:now};
const selected=()=>store.house.state.guestCases.slice(0,5) as GuestCase[];
function fixtureRow(n:number):GuestCase{return{id:`FD-AUTO-MOVE-SYNTHETIC${n}-123-${n}-2026-11-10`,reservationID:`SYNTHETIC${n}`,roomId:`room-${n}`,location:`Synthetic Room ${n}`,category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',time:'2026-11-10T16:00:00Z',guest:'Synthetic Guest',detail:'Original planning and history',severity:'medium',guestOwner:'Reception',opsOwner:'Cleaning',status:n===5?'WAITING_OPS':'OPEN',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',blockedUnitIds:[`123-${n}`]};}
function command():HoldClearanceCommand{return{action:'CLEAR_OWNER_PHYSICAL_HOLDS',operationId:'synthetic-operation-1',preparedAt:now,expectedHouseRevision:10,expectedSourceRevision:20,note:'Owner confirms the selected exact beds were physically checked and cleared.',physicallyConfirmed:true,cases:selected().map(row=>({id:row.id,expectedVersion:row.lifecycleVersion??0,fingerprint:roomMoveHoldFingerprint(row)}))};}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(now));vi.clearAllMocks();store.commits=0;store.events=[];store.mode='';store.readDelay=0;
 store.house={scope:'house',revision:10,updatedAt:now,state:{operatingDate:'2026-11-18',guestCases:[...Array.from({length:5},(_,i)=>fixtureRow(i+1)),{...fixtureRow(6),id:'another-independent-hold',blockedUnitIds:['123-1']}, {...fixtureRow(7),id:'commissioning-history',blockedUnitIds:['123-7'],commissioningDisposition:{kind:'DEVELOPMENT_HISTORY'}}],rooms:{'room-5':'OCCUPIED'},tasks:[{id:'original-work',status:'SUBMITTED',evidence:['retained']}],roomControls:{'room-5':{status:'OCCUPIED'}},eventPreflight:{},auditTrail:[{id:'original-audit'}]}};
 store.pms={sync:{scope:`canonical:${property}:pms-today`,revision:20,syncedAt:now},data:{property:{id:property},date:'2026-11-18',asOf:now,counts:{housekeepingAvailable:true},inHouse:[{reservationID:'OTHER-CURRENT-PARTY',assignedRooms:[{roomID:'123-5'}]}],housekeeping:Array.from({length:7},(_,i)=>({roomID:`123-${i+1}`,roomName:`Synthetic ${i+1}`,occupancyState:i===4?'OCCUPIED':'VACANT',roomOccupied:i===4,roomBlocked:false}))}};
});afterEach(()=>vi.useRealTimers());
it('clears exactly five old physical holds atomically, preserving UNKNOWN guest outcomes, occupied bed and all unrelated data',async()=>{
 const before=structuredClone(store.house.state),response=await clearOwnerPhysicalHolds(command(),owner,masterAccessProfile),body=await response.json();
 expect(response.status).toBe(200);expect(body.receipts).toHaveLength(5);expect(body.meaning).toBe(HOLD_CLEARANCE_MEANING);expect(store.commits).toBe(1);expect(store.events).toHaveLength(1);
 for(let i=0;i<5;i++){const row=store.house.state.guestCases[i];expect(row.blockedUnitIds).toEqual([]);expect(row.roomMoveHoldClearances[0]).toMatchObject({actorId:owner.id,actorName:owner.displayName,recordedAt:now,originalBlockedUnitIds:before.guestCases[i].blockedUnitIds,ownerPhysicallyConfirmed:true});expect({...row,blockedUnitIds:before.guestCases[i].blockedUnitIds,roomMoveHoldClearances:undefined}).toEqual({...before.guestCases[i],roomMoveHoldClearances:undefined});}
 expect({...store.house.state,guestCases:null}).toEqual({...before,guestCases:null});expect(store.house.state.guestCases.slice(5)).toEqual(before.guestCases.slice(5));
 expect([...openBedBlockUnitIds(store.house.state.guestCases)]).toEqual(['123-1','123-7']);expect(activeBedDiscrepancies(store.house.state.guestCases)).toHaveLength(2);
 const score=measureHouseControl({pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:1,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:2,atRisk:0,inspectionDue:0},blockedBeds:openBedBlockUnitIds(store.house.state.guestCases).size});expect(score.checks.find(c=>c.id==='bed-truth')?.level).toBe('FAILED');
});
it('keeps permanent receipt after normal readback/reopening and uncertain response; replay never duplicates',async()=>{
 const c=command();store.mode='lost-response';expect((await clearOwnerPhysicalHolds(c,owner,masterAccessProfile)).status).toBe(503);expect(store.commits).toBe(1);
 expect((await readOwnerPhysicalHolds(owner,masterAccessProfile,c.operationId)).status).toBe(200);
 vi.setSystemTime(new Date('2026-11-18T16:20:00Z'));expect((await clearOwnerPhysicalHolds(c,owner,masterAccessProfile)).status).toBe(200);expect(store.commits).toBe(1);expect(store.events).toHaveLength(1);
 const changed={...c,note:'A different decision must not reuse the original ID'};expect((await clearOwnerPhysicalHolds(changed,owner,masterAccessProfile)).status).toBe(409);expect(store.commits).toBe(1);
});
it('preview is a saved-only read and never initializes or advances an operating day',async()=>{
 const before=structuredClone(store.house),response=await readOwnerPhysicalHolds(owner,masterAccessProfile),body=await response.json();expect(response.status).toBe(200);expect(body.cases).toHaveLength(5);expect(body.sourceAt).toBe(now);expect(store.house).toEqual(before);expect(store.commits).toBe(0);
 store.house.state.operatingDate='2026-11-17';const old=structuredClone(store.house);expect((await readOwnerPhysicalHolds(owner,masterAccessProfile)).status).toBe(503);expect(store.house).toEqual(old);expect(store.commits).toBe(0);
});
it('rechecks source and decision expiry after a slow saved read, rather than using the request-start clock',async()=>{store.readDelay=301_000;const before=structuredClone(store.house);expect((await clearOwnerPhysicalHolds(command(),owner,masterAccessProfile)).status).toBe(409);expect(store.commits).toBe(0);expect(store.house).toEqual(before);});
it.each(['Reception','Front Desk Lead','General Manager','Operations Manager','Maintenance'])('denies %s without reading records or writing',async role=>{expect((await clearOwnerPhysicalHolds(command(),{...owner,role},masterAccessProfile)).status).toBe(403);expect(store.commits).toBe(0);});
it('denies wrong property, removed grant and inactive Owner',async()=>{const cases:Array<[StoredUser,AccessProfile]>=[[owner,{...masterAccessProfile,properties:['OTHER']}],[owner,{...masterAccessProfile,permissions:[]}],[{...owner,active:false},masterAccessProfile]];for(const [user,profile] of cases){expect((await readOwnerPhysicalHolds(user,profile)).status).toBe(403);}expect(store.commits).toBe(0);});
it.each(['house-revision','source-revision','case-version','fingerprint','new-safety','new-unit','commissioned','today-case','source-stale','source-future','source-invalid','wrong-date','wrong-property','missing-unit','duplicate-unit','unmapped','ambiguous-occupancy','expired-preview','no-confirmation','duplicate-target','six-targets','unknown-field'])('rejects %s without any partial clearance',async kind=>{
 const c=command(),before=structuredClone(store.house.state);
 switch(kind){case'house-revision':store.house.revision++;break;case'source-revision':store.pms.sync.revision++;break;case'case-version':store.house.state.guestCases[0].lifecycleVersion=1;break;case'fingerprint':c.cases[0].fingerprint='changed';break;case'new-safety':store.house.state.guestCases[0].containment=true;break;case'new-unit':store.house.state.guestCases[0].blockedUnitIds=['123-2'];break;case'commissioned':store.house.state.guestCases[0].commissioningDisposition={kind:'DEVELOPMENT_HISTORY'};break;case'today-case':{const row=selected()[0];row.id=row.id.replace('2026-11-10','2026-11-18');c.cases[0]={id:row.id,expectedVersion:0,fingerprint:roomMoveHoldFingerprint(row)};break;}case'source-stale':store.pms.sync.syncedAt='2026-11-18T15:54:59Z';break;case'source-future':store.pms.data.asOf='2026-11-18T16:00:01Z';break;case'source-invalid':store.pms.sync.syncedAt='bad';break;case'wrong-date':store.pms.data.date='2026-11-17';break;case'wrong-property':store.pms.data.property.id='OTHER';break;case'missing-unit':store.pms.data.housekeeping.shift();break;case'duplicate-unit':store.pms.data.housekeeping.push(store.pms.data.housekeeping[0]);break;case'unmapped':store.house.state.guestCases[0].roomId='room-other';c.cases[0].fingerprint=roomMoveHoldFingerprint(selected()[0]);break;case'ambiguous-occupancy':store.pms.data.housekeeping[0].occupancyState='INCOMPLETE';break;case'expired-preview':c.preparedAt='2026-11-18T15:54:59Z';break;case'no-confirmation':c.physicallyConfirmed=false as true;break;case'duplicate-target':c.cases[1]=c.cases[0];break;case'six-targets':c.cases.push({id:'six',expectedVersion:0,fingerprint:'six'});break;case'unknown-field':Object.assign(c,{guestOutcome:'RECOVERED'});break;}
 const immediate=structuredClone(store.house.state),response=await clearOwnerPhysicalHolds(c,owner,masterAccessProfile);expect(response.status).toBeGreaterThanOrEqual(400);expect(store.commits).toBe(0);expect(store.events).toHaveLength(0);expect(store.house.state).toEqual(immediate);expect(before.guestCases.slice(1,5).every((r:GuestCase)=>r.blockedUnitIds?.length===1)).toBe(true);
});
it.each(['conflict','audit-failure'])('keeps all five original records intact on %s',async mode=>{store.mode=mode;const before=structuredClone(store.house);expect((await clearOwnerPhysicalHolds(command(),owner,masterAccessProfile)).status).toBeGreaterThanOrEqual(400);expect(store.house).toEqual(before);expect(store.events).toEqual([]);expect(store.commits).toBe(0);});
it.each(['forge','remove','edit','delete-case','re-add-block'])('generic writers cannot %s a physical-hold receipt',async kind=>{
 await clearOwnerPhysicalHolds(command(),owner,masterAccessProfile);const before=structuredClone(store.house.state),after=structuredClone(before);
 if(kind==='forge')delete before.guestCases[0].roomMoveHoldClearances;else if(kind==='remove')delete after.guestCases[0].roomMoveHoldClearances;else if(kind==='edit')after.guestCases[0].roomMoveHoldClearances[0].note='forged';else if(kind==='delete-case')after.guestCases.shift();else after.guestCases[0].blockedUnitIds=['123-1'];
 expect(()=>assertRoomMoveProofPreserved(before,after)).toThrow(/server-owned/);
});
it('older normal Guest recovery updates preserve receipt and do not recreate a hold',async()=>{await clearOwnerPhysicalHolds(command(),owner,masterAccessProfile);const before=selected()[0],after=applyGuestRecoveryAction(before,{type:'START_CARE'},'Synthetic Reception',now);expect(()=>assertRoomMoveProofPreserved({guestCases:[before]},{guestCases:[after]})).not.toThrow();expect(after.blockedUnitIds).toEqual([]);expect(after.roomMoveHoldClearances).toEqual(before.roomMoveHoldClearances);expect(after.guestOutcome).toBe('UNKNOWN');});
