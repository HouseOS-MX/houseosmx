import React from 'react';
import type {RequirementReadiness,RequirementReadinessIssue} from '@/domain/requirement-readiness';
import styles from './RequirementReadinessNotice.module.css';

export function RequirementReadinessNotice({message,issues=[],legacyVerificationDebt=[],confirmation,incomplete=true}:{message?:string;issues?:RequirementReadinessIssue[];legacyVerificationDebt?:RequirementReadiness['legacyVerificationDebt'];confirmation?:{at:string;state:string};incomplete?:boolean}){
 const status=confirmation?`Front Desk controls · ${confirmation.state.replaceAll('_',' ')}${incomplete?' · Readiness incomplete':''}`:'Readiness incomplete';
 return <section className={styles.notice} aria-label={incomplete?'Requirement readiness':'Front Desk controls status'}><details className={styles.details}>
  <summary className={styles.summary}><span role="status">{status}</span><span className={styles.link}>Details</span></summary>
  <div className={styles.content}>
  {confirmation&&<p>Front Desk controls · {confirmation.state} · confirmed <time dateTime={confirmation.at}>{confirmation.at}</time></p>}
  {message&&<p>{message}</p>}
  {issues.length>0&&<details><summary>View timestamp diagnostics ({issues.length})</summary>
   <ul style={{maxHeight:'20rem',overflowY:'auto'}}>{issues.map((issue,index)=><li key={`${issue.sourceRef}:${issue.code}:${index}`}><code>{issue.sourceRef}</code> · {issue.code} · {issue.code==='UNRESOLVED_CREATION_TIMESTAMP'?`creation ${JSON.stringify(issue.rawCreation)}; deadline ${JSON.stringify(issue.rawDeadline??null)}`:`deadline ${JSON.stringify(issue.rawDeadline)}`}</li>)}</ul>
  </details>}
  {legacyVerificationDebt.length>0&&<details><summary>Legacy verification review ({legacyVerificationDebt.length})</summary>
   <p>{legacyVerificationDebt.filter(x=>x.treatment==='HISTORICAL_UNVERIFIED').length} historical diagnostic-only · {legacyVerificationDebt.filter(x=>x.treatment==='OPERATIONALLY_ACTIVE').length} active · {legacyVerificationDebt.filter(x=>x.treatment==='NEEDS_HUMAN_REVIEW').length} need evidence review. No case is verified or closed by this classification.</p>
   <ul style={{maxHeight:'20rem',overflowY:'auto'}}>{legacyVerificationDebt.map(x=><li key={x.sourceRef}><code>{x.sourceRef}</code> · {x.treatment} · {x.reason} · <a href={'/operations/historical-clearance?sourceRef='+encodeURIComponent(x.sourceRef)}>Review clearance evidence</a></li>)}</ul>
  </details>}
  </div></details></section>;
}

