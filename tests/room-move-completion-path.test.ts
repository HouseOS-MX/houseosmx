import {expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import type {GuestCase,TaskInstance} from '@/domain/types';
import {guestCaseRequirementProjection} from '@/domain/guest-recovery';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';

vi.mock('@/server/binding-store',()=>({upsertRequirement:vi.fn(async row=>row),appendOperationalEvent:vi.fn()}));
import {applyWorkProgress} from '@/server/requirement-work';

// Synthetic analogue of a retained move, a later source-terminal turnover and
// new checkout demand. This documents the unresolved execution boundary; it is
// not acceptance of a repair or permission to release the physical block.
it('reproduces the linked room-move completion gate without inventing guest recovery or clearing the hold',async()=>{
 const id='FD-AUTO-MOVE-SYNTHETIC-123-3-2026-11-10';
 const guestCase:GuestCase={id,time:'2026-11-10T19:35:46Z',guest:'Synthetic Guest',category:'Room move turnover',severity:'medium',detail:'Synthetic move from Bed 3 to Bed 6',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',reservationID:'SYNTHETIC',blockedUnitIds:['123-3'],guestOutcome:'UNKNOWN'};
 const row:Requirement={id:'synthetic-move-requirement',key:'synthetic-move',propertyId:'8335835769864192',source:'GUEST',sourceRef:id,subjectType:'GUEST_CASE',subjectId:id,guestCaseId:id,roomId:'room-25',observation:'Room move turnover',requiredOutcome:'Clean and independently verify the exact vacated unit',priority:'NORMAL',ownerFunction:'Cleaning',...guestCaseRequirementProjection(guestCase,true),policy:{source:'PUBLISHED_STANDARD',standardId:'std-frontdesk-room-move-turnover',standardVersion:1,checklistId:'cl-frontdesk-room-move-turnover',verificationPolicy:'INDEPENDENT',independentVerification:true,evidencePolicy:['INSPECTION'],deadlinePolicy:'FIXED_OFFSET',escalationPolicy:[]},evidenceIds:[],createdAt:guestCase.time,updatedAt:guestCase.time};
 const tasks=['fd-move-01','fd-move-02','fd-move-03'].map((item,index)=>({id:`requirement:${row.id}:${item}`,requirementId:row.id,checklistItemId:item,status:'VERIFIED',evidence:[`Synthetic physical inspection ${index+1}`],verifier:index===2?'Synthetic Independent Verifier':'Synthetic Cleaner',verifiedAt:'2026-11-12T15:00:00Z'} as TaskInstance));
 const before=JSON.stringify({guestCase,tasks});
 const result=await applyWorkProgress(row,tasks);
 expect(result.status).toBe('OPEN');
 expect(result.verification).toBeUndefined();
 expect(openBedBlockUnitIds([guestCase]).has('123-3')).toBe(true);
 expect(JSON.stringify({guestCase,tasks})).toBe(before);
 expect(result.id).toBe(row.id);
 expect(result.evidenceIds).toHaveLength(3);
});
