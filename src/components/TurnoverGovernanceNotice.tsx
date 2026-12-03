"use client";
import {workLocation,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import type {TurnoverGovernanceIssue} from "@/domain/turnover-governance";
import {HouseMapStatusIcon} from './HouseMapStatus';
import styles from './TurnoverGovernanceNotice.module.css';

const count=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
const nextAction:Record<Exclude<TurnoverGovernanceIssue['reason'],'SYNCHRONIZATION_FAILED'>,string>={
 MISSING_GOVERNED_REQUIREMENT:'Work link missing. Ask Management to confirm the current bed task.',
 LEGACY_POLICY:'Older work link. Ask Management to reconcile it with the current standard.',
 TERMINAL_REQUIREMENT:'Closed work link. Ask Management to review the current bed task.',
};

/** Display only: hiding a clear notice never changes the queue or release checks. */
export function TurnoverGovernanceNotice({queue,current}:{queue:CloudbedsWorkQueue|null;current?:boolean}){
 const governance=queue?.turnoverGovernance;
 // No model also means the optional governance feature may be inactive. The
 // callers retain their existing queue-loading and unavailable-source feedback.
 if(!queue||!governance)return null;
 const issues=governance.issues;
 const complete=current!==false&&queue.sourceFreshness==='LIVE'&&queue.housekeepingAvailable===true&&
  governance.status==='INCOMPLETE'&&governance.reason==='INCOMPLETE_GOVERNED_LINKAGE'&&count(governance.eligibleTurnovers)&&count(governance.linkedTurnovers)&&
  governance.linkedTurnovers<=governance.eligibleTurnovers&&Array.isArray(issues)&&Array.isArray(queue.turnover)&&
  issues.length===governance.eligibleTurnovers-governance.linkedTurnovers&&
  issues.every(issue=>issue&&typeof issue.workId==='string'&&Boolean(issue.workId)&&Object.hasOwn(nextAction,issue.reason))&&
  new Set(issues.map(issue=>issue.workId)).size===issues.length;
 if(complete&&!issues.length)return null;
 const rows=complete?issues.map(issue=>{
  const item=queue.turnover.find(row=>row.id===issue.workId);
  return item&&item.mappingConfidence!=='UNMAPPED'&&(item.houseRoomNumber||item.roomName)?{issue,location:workLocation(item)}:null;
 }):[];
 const identified=rows.filter((row):row is NonNullable<typeof row>=>row!==null);
 if(!complete||!identified.length)return <section className={`card ${styles.notice} ${styles.unavailable}`} role="status" aria-label="Bed readiness">
  <HouseMapStatusIcon status="UNKNOWN" decorative/><span>Bed readiness temporarily unavailable. Check again before releasing a bed.</span>
 </section>;
 return <section className={`card ${styles.notice}`} role="status" aria-label="Bed readiness">
  <div className={styles.heading}><HouseMapStatusIcon status="AT_RISK" decorative/><div className="cardhead"><h3>Bed readiness needs review</h3></div></div>
  <ul className={styles.items}>{identified.map(row=><li key={row.issue.workId}><b>{row.location}</b><span>{nextAction[row.issue.reason as keyof typeof nextAction]}</span></li>)}</ul>
  {identified.length<rows.length&&<p className={styles.partial}>Other affected bed locations are unconfirmed. Ask Management to review the saved source.</p>}
 </section>;
}
