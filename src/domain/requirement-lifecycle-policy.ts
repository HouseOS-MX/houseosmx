import type {Requirement} from './requirement';

export type LifecyclePolicy={id:string;matches:(row:Requirement)=>boolean;current:string;normalHistory:string;consequencesPersist:boolean;terminalStates:readonly string[];successor:string;neverHide:readonly string[]};
const terminalStates=['VERIFIED','CANCELLED','SUPERSEDED'] as const;
const protections=['Unfinished physical work or independent inspection','Explicit owner block, dispute, dependency or deferral','Unresolved guest, payment, safety or Maintenance consequence','Missing authoritative source evidence'] as const;
const dated=(id:string,matches:LifecyclePolicy['matches'],current:string,normalHistory:string,successor:string):LifecyclePolicy=>({id,matches,current,normalHistory,successor,consequencesPersist:true,terminalStates,neverHide:protections});
const persistent=(id:string,matches:LifecyclePolicy['matches'],current:string):LifecyclePolicy=>({id,matches,current,normalHistory:'Actual canonical terminal state; elapsed time does not resolve this obligation.',successor:'No automatic date successor.',consequencesPersist:true,terminalStates,neverHide:protections});

/** Explicit source/type policies. A new unmatched type is visible and needs policy;
 * neither this registry nor the projection writes Requirement history. */
export const requirementLifecyclePolicies:readonly LifecyclePolicy[]=[
 persistent('GUEST_OPERATIONAL_HANDOFF',r=>r.source==='GUEST'&&Boolean(r.policy.guestOperationalHandoff),'Named operational work remains current until explicit recorded restoration or an authorized lifecycle action. Acceptance alone never resolves it; guest follow-up is separate.'),
 dated('STAYOVER',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('stayover:'),'Eligible daily service under the current published Standard; unfinished service/inspection remains current.','Prior daily service window ends under complete current source truth, unless an unfinished physical consequence remains.','Current eligible daily service; no inferred completion.'),
 dated('TURNOVER',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('turnover-'),'Dirty/released unit, cleaning, submitted inspection, rejection or unresolved physical condition.','Independent READY, actual terminal state, or a confirmed new departure/move cycle on the exact physical unit; pending inspection cannot be replaced.','Confirmed current departure/move turnover on the exact unit.'),
 dated('ARRIVAL',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('arrival-ready-'),'Current arrival/readiness event or unresolved attached consequence.','Complete source proves the arrival event ended; unfinished physical inspection and attached consequences stay current.','Canonical current arrival event.'),
 dated('DEPARTURE',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('departure-reconcile-'),'Current departure reconciliation or unresolved attached consequence.','Complete source proves the departure event ended; physical and guest consequences stay current.','Canonical current departure event.'),
 persistent('OCCUPANCY_SAFETY',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('occupancy-reconcile-'),'Unresolved occupancy/safety reconciliation; absence alone never resolves it.'),
 dated('NO_SHOW',r=>r.source==='GUEST'&&r.subjectType==='GUEST_CASE'&&r.sourceRef.startsWith('FD-AUTO-NOSHOW-')&&r.policy.standardId==='std-frontdesk-noshow','Current arrival/reservation event, due follow-up or unresolved inline consequence.','Canonical case resolution or an ended prior arrival/reservation event; separately represented consequences remain current.','Ended canonical reservation event; no fabricated verification.'),
 dated('LATE_CHECKOUT',r=>r.source==='GUEST'&&r.subjectType==='GUEST_CASE'&&r.policy.standardId==='std-frontdesk-late-checkout','Unresolved late-checkout source/case/workflow and consequences.','Existing strict routine late-checkout resolution rule: resolved case, completed follow-up, no unresolved task/control/consequence.','Actual canonical case resolution.'),
 persistent('ROOM_MOVE_PHYSICAL',r=>r.source==='GUEST'&&r.subjectType==='GUEST_CASE'&&r.sourceRef.startsWith('FD-AUTO-MOVE-')&&r.policy.standardId==='std-frontdesk-room-move-turnover','Vacated unit and independent Front Desk READY proof remain governed, even on a prior service date.'),
 dated('DATED_GUEST_DATA',r=>r.source==='SYSTEM'&&/^guest-data-completeness:\d{4}-\d{2}-\d{2}$/.test(r.sourceRef),'Current operating-date source completeness control.','Prior source-truth snapshot with a canonical current-date successor and no downstream object or human control.','Canonical current-date guest-data control.'),
 persistent('MAINTENANCE',r=>r.source==='MAINTENANCE'||Boolean(r.maintenanceId),'Actual unresolved Maintenance ticket/work/verification.'),
 persistent('PAYMENT_CONSEQUENCE',r=>r.sourceRef.startsWith('guest-consequence:payment:'),'Unresolved independently represented payment/financial consequence.'),
 persistent('INVENTORY_CONSEQUENCE',r=>r.sourceRef.startsWith('guest-consequence:inventory:'),'Unresolved independently represented held/unusable inventory consequence.'),
 persistent('CAPACITY_CONTROL',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('capacity:'),'Active canonical capacity control; governed by its source lifecycle.'),
 persistent('FUTURE_OCCUPANCY_CONTROL',r=>r.source==='CLOUDBEDS'&&r.sourceRef.startsWith('future-occupancy:'),'Active planning control; future service dates are scheduled and excluded from current attention.'),
 persistent('CURRENT_GUEST_DATA_CONTROL',r=>r.source==='SYSTEM'&&['dob-capture-current','nationality-capture-current'].includes(r.sourceRef),'Current DOB/nationality control; its established source lifecycle governs resolution.'),
 persistent('REVENUE_CONTROL',r=>r.source==='SYSTEM'&&r.sourceRef.startsWith('bar-revenue-pace:'),'Active Bar revenue control; financial truth and existing source lifecycle remain authoritative.'),
 persistent('TASK_EXECUTION',r=>r.source==='TASK'&&r.subjectType==='TASK','Actual governed task execution/verification; a dated task never expires solely by age.'),
 persistent('EXCEPTION',r=>r.source==='EXCEPTION'&&['ROOM','HOUSE'].includes(r.subjectType),'Actual unresolved exception, recovery and owner action.'),
 persistent('BIRTHDAY_ACTIVATION',r=>r.source==='GUEST'&&r.policy.standardId==='std-guest-birthday-activation','Existing Birthday workflow governs execution and closure.'),
 persistent('ROOM_STATE_CONTROL',r=>r.source==='SYSTEM'&&r.subjectType==='ROOM'&&r.sourceRef.startsWith('room-state:'),'Unresolved canonical room condition and its published Standard.'),
 persistent('HANDOVER_ACTION',r=>r.source==='HANDOVER'&&r.subjectType==='HANDOVER','Explicit handover next action remains outstanding until its canonical lifecycle ends.'),
 persistent('STANDARD_AUDIT',r=>r.source==='STANDARD'&&r.subjectType==='OTHER','Actual unresolved Standard audit and corrective action.'),
 persistent('STAYOVER_RULE_CONTROL',r=>r.source==='SYSTEM'&&r.sourceRef==='operating-rule:stayover','Management must establish executable stayover policy; actual published policy/source lifecycle governs closure.'),
 persistent('EVENT_ACTION',r=>r.source==='EVENT'&&r.subjectType==='EVENT','Unresolved canonical event readiness or governed event action; elapsed dates do not imply completion.'),
];
export const unknownLifecyclePolicy:LifecyclePolicy={...persistent('UNKNOWN_LIFECYCLE_POLICY',()=>true,'UNKNOWN / NEEDS POLICY: preserve non-terminal work until an explicit source/type policy exists.'),normalHistory:'Actual terminal state only; unknown work never auto-hides.'};
export const lifecyclePolicyFor=(row:Requirement)=>requirementLifecyclePolicies.find(policy=>policy.matches(row))||unknownLifecyclePolicy;

/** Service identity, not an age threshold. Case identity is supplied by canonical context. */
export function requirementServiceDate(row:Requirement):string|null{
 const ref=row.sourceRef;
 const value=/^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(ref)?.[1]
  ||/^(?:turnover|arrival-ready|departure-reconcile|occupancy-reconcile)-(\d{4}-\d{2}-\d{2})-/.exec(ref)?.[1]
  ||/^(?:guest-data-completeness|future-occupancy):(\d{4}-\d{2}-\d{2})$/.exec(ref)?.[1];
 return value||null;
}
