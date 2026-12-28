import {expect,it} from 'vitest';
import {archivedBirthdayAlert} from '@/domain/deeper-house-review';
import {approveApproval,declineApproval,createApproval,markApprovalPending,approvalIsOpen,type Approval} from '@/domain/approval';

const requester={id:'requester',name:'Desk'},at='2026-03-02T18:00:00Z',day='2026-03-11';
const pending=markApprovalPending(createApproval({
 id:'one',propertyId:'hotel',subjectType:'GUEST_MOMENT',subjectId:'stay',policyKey:'GUEST_MOMENT_SPEND_GM',
 requestedAt:at,requestedBy:requester,dueAt:null,dedupeKey:'one',amount:375,
 requiredDecision:'Plan',impact:'Celebration',recommendedAction:'Review',noDecisionConsequence:'Remain on hold',
 authorityChain:[{label:'GM',permission:'GUEST_MOMENTS_VIEW',position:'General Manager'}],
 metadata:{birthdayDate:'2026-03-02'},
}),requester,at);
const archived:Approval={...pending,deeperHouseArchive:{id:pending.id,requestedAt:at,amount:375,occasion:'2026-03-02',archivedAt:'2026-03-10T18:00:00Z'}};
it('removes just the marked past birthday alert without a decision or a change to the original request',()=>{
 expect(archivedBirthdayAlert(archived,day)).toBe(true);
 expect(approvalIsOpen(archived)).toBe(true);
 expect(archived.events.map(e=>e.type)).toEqual(['REQUESTED','PENDING']);
 expect(archivedBirthdayAlert(pending,day)).toBe(false);
 expect(archivedBirthdayAlert({...pending,metadata:{...pending.metadata,deeperHouseArchive:archived.deeperHouseArchive}},day)).toBe(false);
});
it('keeps new, changed, rescheduled, ambiguous, escalated and decided requests visible',()=>{
 expect(archivedBirthdayAlert(archived,'2026-03-02')).toBe(false);
 const changed:Partial<Approval>[]=[{id:'two'},{amount:380},{requestedAt:'2026-03-03T18:00:00Z'},
  {metadata:{}},{metadata:{...pending.metadata,celebrationDate:'2026-03-09'}},
  {metadata:{...pending.metadata,celebrationDate:'2026-03-12'}},{subjectType:'OTHER'},
  {policyKey:'GUEST_MOMENT_SPEND_OWNER'},{status:'ESCALATED'},{dueAt:at},
  approveApproval(archived,{id:'gm',name:'Manager'},at),declineApproval(archived,{id:'gm',name:'Manager'},at)];
 for(const update of changed)expect(archivedBirthdayAlert({...archived,...update},day)).toBe(false);
});
