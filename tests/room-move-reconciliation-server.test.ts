import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {GuestCase} from '@/domain/types';
import type {Requirement} from '@/domain/requirement';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';
import {createTurnoverAcceptanceRecord,TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';

const f=vi.hoisted(()=>({docs:new Map<string,any>(),today:null as any,item:null as any,current:[] as any[],original:[] as any[],events:[] as any[],sourceEstablished:true,conflict:false,uncertain:false,hideReadback:false,commit:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)||null),commitRoomMoveDocuments:async(writes:any[],actor:string,audit:any)=>{
 f.commit(writes,actor,audit);if(f.uncertain)throw Error('Lost reply');if(f.conflict||writes.some(w=>(f.docs.get(w.scope)?.revision||0)!==w.expectedRevision))return{ok:false};
 for(const w of writes.filter(w=>!w.assertOnly))f.docs.set(w.scope,{scope:w.scope,revision:w.expectedRevision+1,state:structuredClone(w.state)});
 f.events.push(audit);if(f.hideReadback)f.events=[];return{ok:true};
}}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:async()=>structuredClone(f.today)}));
vi.mock('@/server/cloudbeds-operations',()=>({buildCloudbedsOperationsQueue:()=>({date:'2026-11-12',asOf:f.today.data.asOf,turnover:[f.item],arrivalReadiness:[]})}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:async()=>({sourceEstablished:f.sourceEstablished,retainedRequirements:f.current})}));
vi.mock('@/server/binding-store',()=>({listRequirementsBySourceRefs:async()=>f.original,listOperationalEvents:async()=>f.events}));
import {reconcileRoomMovePhysical,type RoomMoveReconciliationCommand} from '@/server/room-move-physical-reconciliation';

const date='2026-11-12',at='2026-11-12T16:00:00Z',unit='123-3',workId=`turnover-${date}-${unit}`,scope=`housekeeping-${date}`,property='8335835769864192';
const user={id:'synthetic-frontdesk',displayName:'Synthetic Front Desk',userCode:'91',role:'Reception',active:true,createdAt:at};
const profile:AccessProfile={id:'synthetic',label:'Synthetic',mode:'USER',properties:[property],permissions:'ALL'};
const command=():RoomMoveReconciliationCommand=>({date,workId,caseId:`FD-AUTO-MOVE-SYNTHETIC-${unit}-2026-11-10`,operationId:'synthetic-operation',note:'Physically inspected exact unit and reconciled party assignment',physicallyConfirmed:true,expectedHouseRevision:10,expectedWorkRevision:2});
const doc=(scope:string,state:unknown,revision=1)=>f.docs.set(scope,{scope,state,revision});
const row=()=>f.docs.get('house').state.guestCases[0] as GuestCase;
const req=(source:'GUEST'|'CLOUDBEDS',id:string,sourceRef:string):Requirement=>({id,key:id,source,sourceRef,propertyId:property,subjectType:source==='GUEST'?'GUEST_CASE':'ROOM',subjectId:sourceRef,guestCaseId:source==='GUEST'?sourceRef:undefined,observation:'Synthetic physical work',requiredOutcome:'Independent readiness',priority:'NORMAL',status:'OPEN',ownerFunction:'Cleaning',policy:{source:'PUBLISHED_STANDARD',standardId:source==='GUEST'?'std-frontdesk-room-move-turnover':'std-cloudbeds-turnover',standardVersion:1,independentVerification:true,evidencePolicy:[],verificationPolicy:'INDEPENDENT',deadlinePolicy:'SOURCE',escalationPolicy:[]},evidenceIds:['original-evidence'],createdAt:'2026-11-10T19:35:00Z',updatedAt:at});
beforeEach(()=>{
 vi.clearAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date(at));f.docs=new Map();f.events=[];f.conflict=false;f.uncertain=false;f.hideReadback=false;f.sourceEstablished=true;
 const c:GuestCase={id:command().caseId,reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic Guest',time:'2026-11-10T19:35:00Z',severity:'medium',detail:'Move from 3 to 6',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',blockedUnitIds:[unit],guestOutcome:'UNKNOWN'};
 doc('house',{operatingDate:date,guestCases:[c],rooms:{'room-25':'DIRTY'},tasks:[{id:'original-task',status:'VERIFIED',evidence:['original inspection']}]},10);
 doc(scope,{[workId]:{status:'VERIFIED',evidence:['retained older evidence'],verifier:'Old verifier',acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Old verifier','2026-11-12T15:00:00Z'),updatedAt:'2026-11-12T15:00:00Z'}},2);
 doc('tools',{maintenanceTickets:[]});doc('requirement-lifecycle-v1',{controls:{}});doc('frontdesk-late-checkout-'+date,{});
 doc('cloudbeds-room-move-ledger-v1',{version:1,assignments:{},moves:[{id:'retained-move',operatingDate:'2026-11-10',reservationID:'SYNTHETIC',detectedAt:'2026-11-10T19:35:00Z',fromPhase:'IN_HOUSE',toPhase:'IN_HOUSE',removedUnits:[{roomID:unit}],addedUnits:[{roomID:'123-6'}]}]});
 f.today={data:{property:{id:property},date,asOf:'2026-11-12T15:59:30Z',counts:{housekeepingAvailable:true,inHouseReservations:1},inHouse:[{reservationID:'SYNTHETIC',status:'checked_in',assignedRooms:[{roomID:'123-6'}]}],housekeeping:[{roomID:unit,roomOccupied:false,roomBlocked:false,occupancyState:'VACANT',roomCondition:'dirty'}]},sync:{scope:`canonical:${property}:pms-today`,revision:20,syncedAt:'2026-11-12T15:59:31Z',ageMs:29000,freshness:'LIVE'}};doc(f.today.sync.scope,{source:'synthetic'},20);
 f.item={id:workId,kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'DIFFERENT',guestName:'Synthetic Checkout',roomID:unit,roomName:'25 Bed 3',houseRoomId:'room-25',mappingConfidence:'EXACT_LABEL',units:1,priority:'STANDARD',dueAt:'Today',outcome:'Verify ready',evidence:'Confirmed checkout',workReleased:true,roomOccupied:false,roomBlocked:false} satisfies CloudbedsWorkItem;
 f.current=[req('CLOUDBEDS','current-turnover',workId)];f.original=[req('GUEST','original-guest',command().caseId)];
});afterEach(()=>vi.useRealTimers());
it('binds the current canonical cycle atomically without reopening a terminal predecessor or closing guest recovery',async()=>{
 const original=structuredClone(f.original),tasks=structuredClone(f.docs.get('house').state.tasks),oldWork=structuredClone(f.docs.get(scope).state[workId]);
 const response=await reconcileRoomMovePhysical(command(),user,profile);expect(response.status).toBe(200);expect(await response.json()).toMatchObject({ok:true,committed:true,reconciliation:{requirementId:'current-turnover',originalRequirementId:'original-guest',sourceRevision:20}});
 expect(row()).toMatchObject({status:'OPEN',guestOutcome:'UNKNOWN',blockedUnitIds:[unit]});expect(f.original).toEqual(original);expect(f.docs.get('house').state.tasks).toEqual(tasks);
 expect(f.docs.get(scope).state[workId]).toMatchObject({status:'OPEN',evidence:oldWork.evidence,updatedAt:new Date(at).toISOString()});expect(f.docs.get(scope).state[workId].acceptance).toBeUndefined();expect(f.docs.get(scope).state[workId].verifier).toBeUndefined();
 expect(f.events).toHaveLength(1);expect(f.events[0].payload.previousWork).toEqual(oldWork);expect(f.commit).toHaveBeenCalledTimes(1);expect(f.commit.mock.calls[0][0].filter((w:any)=>w.assertOnly)).toHaveLength(5);
 const replay=await reconcileRoomMovePhysical(command(),user,profile);expect(await replay.json()).toMatchObject({ok:true,duplicate:true});expect(f.commit).toHaveBeenCalledTimes(1);
});
it.each(['inactive','no-permission','wrong-property'])('denies %s before any write',async kind=>{
 const u={...user,active:kind!=='inactive'},p={...profile,...(kind==='no-permission'?{permissions:[] as []}:{}),...(kind==='wrong-property'?{properties:['other']}: {})};
 expect((await reconcileRoomMovePhysical(command(),u,p)).status).toBe(403);expect(f.commit).not.toHaveBeenCalled();
});
it('ignores Cloudbeds DND alone for a confirmed Apapacho room move',async()=>{
 f.today.data.housekeeping[0].doNotDisturb=true;
 expect((await reconcileRoomMovePhysical(command(),user,profile)).status).toBe(200);
});
it.each(['occupied','uncertain','pms-block','refused','party-still-here','party-absent','duplicate-party','unassigned-party','stale','future','bad-confirmation','wrong-property','wrong-date','incomplete','missing-original-move','other-hold','room-hold','maintenance','unmapped','not-released','wrong-unit','duplicate-turnover','source-incomplete','missing-current','terminal-current','terminal-original','unpublished-current','lifecycle-hold','revision-conflict'] as const)('fails closed for %s without a mutation',async kind=>{
 const unitRow=f.today.data.housekeeping[0],party=f.today.data.inHouse[0];
 switch(kind){case'occupied':unitRow.roomOccupied=true;break;case'uncertain':unitRow.occupancyState='UNKNOWN';break;case'pms-block':unitRow.roomBlocked=true;break;case'refused':unitRow.refusedService=true;break;case'party-still-here':party.assignedRooms=[{roomID:unit}];break;case'party-absent':f.today.data.inHouse=[];f.today.data.counts.inHouseReservations=0;break;case'duplicate-party':f.today.data.inHouse.push({...party});f.today.data.counts.inHouseReservations=2;break;case'unassigned-party':party.assignedRooms=[];break;case'stale':f.today.data.asOf='2026-11-12T15:54:59Z';break;case'future':f.today.data.asOf='2026-11-12T16:00:01Z';break;case'bad-confirmation':f.today.sync.syncedAt='invalid';break;case'wrong-property':f.today.data.property.id='other';break;case'wrong-date':f.today.data.date='2026-11-11';break;case'incomplete':f.today.data.counts.inHouseReservations=2;break;case'missing-original-move':f.docs.get('cloudbeds-room-move-ledger-v1').state.moves=[];break;case'other-hold':f.docs.get('house').state.guestCases.push({...row(),id:'other-independent-hold'});break;case'room-hold':f.docs.get('house').state.rooms['room-25']='SPECIAL_HOLD';break;case'maintenance':f.docs.get('tools').state.maintenanceTickets=[{sourceWorkId:workId,defectImpact:'BLOCKING',status:'OPEN'}];break;case'unmapped':f.item.mappingConfidence='UNMAPPED';break;case'not-released':f.item.workReleased=false;break;case'wrong-unit':f.item.roomID='123-6';break;case'duplicate-turnover':f.current.push({...f.current[0],id:'duplicate-current'});break;case'source-incomplete':f.sourceEstablished=false;break;case'missing-current':f.current=[];break;case'terminal-current':f.current[0].status='VERIFIED';break;case'terminal-original':f.original[0].status='VERIFIED';break;case'unpublished-current':f.current[0].policy.source='SOURCE_TRUTH';break;case'lifecycle-hold':f.docs.get('requirement-lifecycle-v1').state.controls={'current-turnover':{block:{reason:'Independent hold'}}};break;case'revision-conflict':f.docs.get('house').revision++;break;}
 const before=JSON.stringify([...f.docs]);expect((await reconcileRoomMovePhysical(command(),user,profile)).status).toBe(409);expect(f.commit).not.toHaveBeenCalled();expect(JSON.stringify([...f.docs])).toBe(before);
});
it('does not retry a conflicting atomic write',async()=>{f.conflict=true;expect((await reconcileRoomMovePhysical(command(),user,profile)).status).toBe(409);expect(f.commit).toHaveBeenCalledTimes(1);expect(row().roomMovePhysicalReconciliations).toBeUndefined();});
it('reports an uncertain transaction honestly without automatic replay',async()=>{f.uncertain=true;const r=await reconcileRoomMovePhysical(command(),user,profile);expect(r.status).toBe(503);expect(await r.json()).toMatchObject({ok:false,committed:'UNKNOWN'});expect(f.commit).toHaveBeenCalledTimes(1);});
it('does not claim success when committed audit readback cannot be confirmed',async()=>{f.hideReadback=true;const r=await reconcileRoomMovePhysical(command(),user,profile);expect(r.status).toBe(503);expect(await r.json()).toMatchObject({ok:false,committed:true});expect(row().roomMovePhysicalReconciliations).toHaveLength(1);expect(f.commit).toHaveBeenCalledTimes(1);});
