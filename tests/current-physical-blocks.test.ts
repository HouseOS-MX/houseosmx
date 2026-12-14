import {beforeEach,expect,it,vi} from 'vitest';
import {currentPhysicalBlocks} from '@/server/current-physical-blocks';
import {projectHouseState,mergeAuthorizedHouseState} from '@/server/shared-state-policy';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),failed:false}));
vi.mock('@/server/house-store',()=>({
 readSharedDocumentFields:async(scope:string,fields:string[])=>{if(fields.length===1)expect(fields).toEqual(scope==='tools'?['maintenanceTickets']:['guestCases']);else expect(fields).toEqual(['guestCases','operatingDate','rooms','roomControls']);if(f.failed)throw Error('Storage unavailable');return f.docs.get(scope);},
 getSharedDocumentRaw:async(scope:string)=>f.docs.get(scope),
}));
const queue={ok:true,date:'2026-11-12',asOf:'2026-11-12T16:00:00Z',turnover:[],arrivalReadiness:[],counts:{turnoverItems:0,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0}} satisfies CloudbedsWorkQueue;
it('retains all physical holds before the House rollover and refuses stale dates',async()=>{
 vi.useFakeTimers({toFake:['Date']});
 try{
  vi.setSystemTime(new Date('2026-11-12T09:00:00Z'));
  const house=f.docs.get('house').state;
  house.operatingDate='2026-11-11';
  f.docs.set('tools',{state:{maintenanceTickets:[]}});
  const q={...queue,asOf:'2026-11-12T08:59:00Z',turnoverTraining:{propertyId:'8335835769864192',enabled:true,available:true,revision:1}};
  expect(await currentPhysicalBlocks(q)).toEqual({status:'CURRENT',unitIds:['123-3']});
  expect((await currentPhysicalBlocks({...q,asOf:'2026-11-12T08:54:59Z'})).status).toBe('UNAVAILABLE');
  house.operatingDate='2026-11-10';
  expect((await currentPhysicalBlocks(q)).status).toBe('UNAVAILABLE');
 }finally{vi.useRealTimers()}
});
const cleaner={id:'synthetic-cleaner',label:'Synthetic Cleaning',mode:'USER' as const,properties:['8335835769864192'],permissions:['HOUSEKEEPING_VIEW' as const]};
beforeEach(()=>{f.failed=false;f.docs=new Map([['house',{state:{guestCases:[{id:'PRIVATE-CASE',reservationID:'PRIVATE-RESERVATION',guest:'PRIVATE-GUEST',detail:'PRIVATE-NOTE',status:'OPEN',blockedUnitIds:['123-3']}]}}]]);});
it('provides exact physical blocks without granting Cleaning Guest visibility',async()=>{
 const runtime=projectHouseState(f.docs.get('house').state,cleaner);expect(runtime).not.toHaveProperty('guestCases');
 const projection=await currentPhysicalBlocks(queue);expect(projection).toEqual({status:'CURRENT',unitIds:['123-3']});
 for(const secret of ['PRIVATE-CASE','PRIVATE-RESERVATION','PRIVATE-GUEST','PRIVATE-NOTE','actorId'])expect(JSON.stringify(projection)).not.toContain(secret);
});
it.each(['failed','missing-house','missing-cases'])('keeps %s source unavailable rather than inventing no holds',async kind=>{
 if(kind==='failed')f.failed=true;if(kind==='missing-house')f.docs.clear();if(kind==='missing-cases')f.docs.get('house').state={};
 expect(await currentPhysicalBlocks(queue)).toEqual({status:'UNAVAILABLE',unitIds:null});
});
it('does not accept derived block projection as a generic House authority',()=>{
 const current=f.docs.get('house').state;expect(mergeAuthorizedHouseState(current,{physicalBlocks:{status:'CURRENT',unitIds:[]}},cleaner).deniedKeys).toEqual(['physicalBlocks']);
});

it('training maps retain Maintenance and recorded room holds without exposing their private contents',async()=>{const q:CloudbedsWorkQueue={...queue,date:'2026-12-01',turnoverTraining:{propertyId:'8335835769864192',enabled:true,available:true,revision:0},turnover:[{id:'one',roomID:'unit-one',houseRoomId:'room-2'},{id:'two',roomID:'unit-two',houseRoomId:'room-3'}].map(row=>({...row,kind:'TURNOVER' as const,ownerFunction:'Cleaning' as const,reservationID:'synthetic',guestName:'Synthetic',roomName:row.houseRoomId,units:1,priority:'STANDARD' as const,dueAt:'Today',outcome:'Physical acceptance',evidence:'Synthetic source'}))};f.docs.set('house',{state:{guestCases:[],operatingDate:q.date,rooms:{'room-2':'SPECIAL_HOLD'},roomControls:{}}});f.docs.set('tools',{state:{maintenanceTickets:[{sourceWorkId:'two',defectImpact:'BLOCKING',status:'OPEN',detail:'PRIVATE MAINTENANCE'}]}});expect(await currentPhysicalBlocks(q)).toEqual({status:'CURRENT',unitIds:['unit-one','unit-two']});f.docs.delete('tools');expect(await currentPhysicalBlocks(q)).toEqual({status:'UNAVAILABLE',unitIds:null})});

it.each(['room','room-control','maintenance','missing-tools','none','nonblocking','closed-defect'])('keeps the independent %s guard visible when a normal move is handed into existing Cleaning',async kind=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-01T20:00:00Z'));try{const date='2026-12-01',at=date+'T20:00:00Z',id='turnover-'+date+'-123-3',moveId='room-move:'+date+':R1:123-3>123-6';const row={id:'FD-AUTO-MOVE-R1-123-3-'+date,reservationID:'R1',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'PRIVATE-GUEST',time:date+'T19:30:00Z',severity:'medium',detail:'Cloudbeds assignment moved from Room 25 Bed 3 to Room 25 Bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',blockedUnitIds:['123-3'],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'};const house={guestCases:[row],operatingDate:date,rooms:kind==='room'?{'room-25':'SPECIAL_HOLD'}:{},roomControls:kind==='room-control'?{'room-25':{status:'BLOCKED'}}:{}};f.docs.set('house',{state:house});f.docs.set('tools',{state:{maintenanceTickets:['maintenance','nonblocking','closed-defect'].includes(kind)?[{sourceWorkId:id,defectImpact:kind==='nonblocking'?'NON_BLOCKING':'BLOCKING',status:kind==='closed-defect'?'VERIFIED':'OPEN',detail:'PRIVATE MAINTENANCE'}]:[]}});if(kind==='missing-tools')f.docs.delete('tools');const q:CloudbedsWorkQueue={...queue,date,asOf:at,property:{id:'8335835769864192',name:'Synthetic'},sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[{id,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'123-3',roomName:'25 - bed 3',houseRoomId:'room-25',mappingConfidence:'EXACT_LABEL',reservationID:'R1',guestName:'PRIVATE-GUEST',units:1,priority:'STANDARD',dueAt:'Today',outcome:'Existing Cleaning',evidence:'Saved source',readinessReason:'ROOM_MOVE',roomMoveId:moveId,assignmentChangedAt:date+'T19:00:00Z',previousRoomIDs:['123-3'],requirementSourceRef:id+':move:'+moveId,sourceObservedAt:at,workReleased:true,releaseState:'RELEASED',roomOccupied:false,roomBlocked:false}]};const before=JSON.stringify(house),result=await currentPhysicalBlocks(q);expect(result).toEqual(kind==='missing-tools'?{status:'UNAVAILABLE',unitIds:null}:{status:'CURRENT',unitIds:['room','room-control','maintenance'].includes(kind)?['123-3']:[]});expect(JSON.stringify(result)).not.toMatch(/PRIVATE|actor|reservation/);expect(JSON.stringify(house)).toBe(before);}finally{vi.useRealTimers();}});
