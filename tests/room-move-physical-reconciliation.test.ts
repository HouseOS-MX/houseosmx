import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {GuestCase} from '@/domain/types';
import type {CloudbedsWorkItem,CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {roomMoveCaseSafetyKey,roomMovePhysicalReconciled,type PhysicalBlockContext} from '@/domain/room-move-physical-reconciliation';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {applyHousekeepingWorkAction} from '@/domain/housekeeping-workflow';
import {TURNOVER_ACCEPTANCE_CRITERIA,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import {assertRoomMoveProofPreserved} from '@/server/room-move-proof-protection';

const now='2026-11-12T16:00:00Z',date='2026-11-12',workId=`turnover-${date}-123-3`;
function fixture(){
 const row:GuestCase={id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-11-10',reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic Guest',time:'2026-11-10T19:35:00Z',severity:'medium',detail:'Move from Bed 3 to Bed 6',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',blockedUnitIds:['123-3'],guestOutcome:'UNKNOWN'};
 row.roomMovePhysicalReconciliations=[{operationId:'synthetic-operation',caseId:row.id,caseSafetyKey:roomMoveCaseSafetyKey(row),originalRequirementId:'original-guest',propertyId:'8335835769864192',date,unitId:'123-3',workId,sourceRef:workId,requirementId:'current-turnover',reconciledAt:'2026-11-12T15:59:00Z',actorId:'synthetic-frontdesk',actorName:'Synthetic Front Desk',note:'Exact bed physically inspected and party assignment reconciled',sourceAt:'2026-11-12T15:58:00Z',sourceRevision:20}];
 const item:CloudbedsWorkItem={id:workId,kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'DIFFERENT',guestName:'Synthetic Guest 2',roomID:'123-3',roomName:'25 Bed 3',houseRoomId:'room-25',units:1,mappingConfidence:'EXACT_LABEL',priority:'STANDARD',dueAt:'Today',outcome:'Verified ready',evidence:'Confirmed checkout',workReleased:true,roomOccupied:false,roomBlocked:false};
 const work:CloudbedsWorkState={status:'OPEN',evidence:[],updatedAt:'2026-11-12T15:59:00Z',updatedBy:'Synthetic Front Desk'};
 return{row,item,work,context:{date,asOf:now,items:[item],work:{[workId]:work}} satisfies PhysicalBlockContext};
}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(now));});afterEach(()=>vi.useRealTimers());
it('retains the default standing hold and scopes only an exact current bridge to current physical work',()=>{
 const{row,context}=fixture();expect(openBedBlockUnitIds([row]).has('123-3')).toBe(true);
 expect(openBedBlockUnitIds([row],context).has('123-3')).toBe(false);expect(row.status).toBe('OPEN');expect(row.guestOutcome).toBe('UNKNOWN');
});
it('requires a new Cleaning submission and twelve independent checks; never recycles prior acceptance',()=>{
 const{row,work,context}=fixture(),proof=row.roomMovePhysicalReconciliations![0];
 work.status='VERIFIED';work.verifier='Old verifier';work.acceptance=createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Old verifier',proof.reconciledAt);
 expect(roomMovePhysicalReconciled(row,context)).toBe(false);
 work.status='OPEN';delete work.acceptance;delete work.verifier;
 expect(()=>applyHousekeepingWorkAction(work,'VERIFY','Synthetic Independent',undefined,now,TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id))).toThrow();
 let next=applyHousekeepingWorkAction(work,'START','Synthetic Cleaner',undefined,now);
 next=applyHousekeepingWorkAction(next,'SUBMIT','Synthetic Cleaner',undefined,now);
 expect(()=>applyHousekeepingWorkAction(next,'VERIFY','Synthetic Cleaner',undefined,now,TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id))).toThrow();
 expect(()=>applyHousekeepingWorkAction(next,'VERIFY','Synthetic Independent',undefined,now,[])).toThrow();
 next=applyHousekeepingWorkAction(next,'VERIFY','Synthetic Independent',undefined,now,TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id));
 context.work[workId]=next;expect(roomMovePhysicalReconciled(row,context)).toBe(true);expect(row.status).toBe('OPEN');
});
it.each(['occupied','blocked','not-released','unmapped','wrong-unit','wrong-room','duplicate','new-cycle','stale','future','invalid-time','old-work','old-proof','changed-safety','high-severity','containment','wrong-property','missing-actor','missing-binding','missing-source-revision'] as const)('preserves the hold for %s evidence',kind=>{
 const{row,item,work,context}=fixture(),proof=row.roomMovePhysicalReconciliations![0];
 switch(kind){case'occupied':item.roomOccupied=true;break;case'blocked':item.roomBlocked=true;break;case'not-released':item.workReleased=false;break;case'unmapped':item.mappingConfidence='UNMAPPED';break;case'wrong-unit':item.roomID='123-6';break;case'wrong-room':item.houseRoomId='room-24';break;case'duplicate':context.items=[item,{...item}];break;case'new-cycle':context.date='2026-11-13';break;case'stale':context.asOf='2026-11-12T15:54:59Z';break;case'future':context.asOf='2026-11-12T16:00:01Z';break;case'invalid-time':context.asOf='invalid';break;case'old-work':work.updatedAt='2026-11-12T15:58:59Z';break;case'old-proof':proof.sourceAt='2026-11-12T16:00:01Z';break;case'changed-safety':row.detail='Care note';row.blockedUnitIds=['123-3','123-4'];break;case'high-severity':row.severity='high';break;case'containment':row.containment=true;break;case'wrong-property':proof.propertyId='another';break;case'missing-actor':proof.actorId='';break;case'missing-binding':proof.requirementId='';break;case'missing-source-revision':proof.sourceRevision=0;break;}
 expect(roomMovePhysicalReconciled(row,context)).toBe(false);expect(openBedBlockUnitIds([row],context).has('123-3')).toBe(true);
});
it('never suppresses another case on the same physical unit',()=>{const{row,context}=fixture();expect(openBedBlockUnitIds([row,{...row,id:'another-independent-hold',roomMovePhysicalReconciliations:undefined}],context).has('123-3')).toBe(true);});
it('keeps guest recovery changes separate without manufacturing a recovered outcome',()=>{const{row,context}=fixture();row.status='WAITING_OPS';row.guestOutcome='UNKNOWN';expect(roomMovePhysicalReconciled(row,context)).toBe(true);expect(row.guestOutcome).toBe('UNKNOWN');});
it.each(['forge','edit','remove','delete-case'])('rejects generic House/Guest writer attempts to %s server-owned proof',kind=>{
 const{row}=fixture(),before={guestCases:[row]},after=structuredClone(before);
 if(kind==='forge')before.guestCases=[];else if(kind==='edit')after.guestCases[0].roomMovePhysicalReconciliations![0].note='forged';else if(kind==='remove')delete after.guestCases[0].roomMovePhysicalReconciliations;else after.guestCases=[];
 expect(()=>assertRoomMoveProofPreserved(before,after)).toThrow(/server-owned/);
});
it('allows generic guest recovery changes that preserve exact proof and unrelated cases',()=>{const{row}=fixture();const after=structuredClone(row);after.detail='New guest-care note';expect(()=>assertRoomMoveProofPreserved({guestCases:[row]},{guestCases:[after]})).not.toThrow();});
