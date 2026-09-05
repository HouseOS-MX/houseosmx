import {approvalNeedsEscalation,escalateApproval} from "@/domain/approval";
import {appendAuditLedger} from "@/server/audit-ledger";
import {listApprovals,updateApprovalRecord} from "@/server/approval-store";

const SYSTEM_ACTOR={id:"system-approval-timeout",name:"SYSTEM · Approval timeout"};

/**
 * Decision 54 timeout processor. It uses only an approval's explicitly stored
 * dueAt. It never manufactures a missing deadline or approval. When the next
 * authority has no approved deadline, escalation occurs and Decision 43 is
 * surfaced as APPROVAL_DEADLINE_UNDEFINED.
 */
export async function processApprovalTimeouts(now=new Date()){
  const rows=await listApprovals();const escalated:string[]=[];const failures:{id:string;error:string}[]=[];
  for(const approval of rows){
    if(!approvalNeedsEscalation(approval,now))continue;
    try{
      const at=now.toISOString();
      const result=await updateApprovalRecord(approval.id,SYSTEM_ACTOR.name,current=>{
        if(!approvalNeedsEscalation(current,now))return current;
        return escalateApproval(current,SYSTEM_ACTOR,at,"Approval deadline passed without an authorized decision.");
      });
      if(!result?.changed)continue;
      escalated.push(approval.id);
      await appendAuditLedger({actor:SYSTEM_ACTOR.name,action:"APPROVAL_ESCALATED",scope:"approvals-v1",target:approval.id,changedKeys:["status","authorityIndex","dueAt","policyGap"],source:"SYSTEM",beforeRevision:null,afterRevision:result.revision,note:`Deadline ${approval.dueAt} passed without decision.`});
    }catch(error){failures.push({id:approval.id,error:error instanceof Error?error.message:"Approval escalation failed."});}
  }
  return{ok:failures.length===0,checked:rows.length,escalated,failures,asOf:now.toISOString()};
}
