import type {ReactNode} from 'react';
import type {ManagementAlert,ManagementAlertCondition} from '@/domain/management-alerts';
import styles from './OverviewAttention.module.css';

export function AttentionRow({severity,category,title,owner,freshness,qualification,action,children,alertId}:{severity:string;category:string;title:string;owner?:string;freshness?:string;qualification?:string;action:ReactNode;children:ReactNode;alertId?:string}){
 return <article className={styles.row} data-severity={severity} data-management-alert={alertId}>
  <div className={styles.classification}><span className={styles.status}><i aria-hidden="true"/>{severity.replaceAll('_',' ')}</span><span className={styles.category}>{category}</span></div>
  <div className={styles.message}><h4>{title}</h4>{owner&&<p className={styles.owner}>{owner}</p>}{freshness&&<p className={styles.freshness}>{freshness}</p>}{qualification&&<p className={styles.qualification}>{qualification}</p>}</div>
  <div className={styles.action}>{action}</div>
  <details className={styles.details}><summary aria-label={`Evidence and context: ${title}`}>Details</summary><div className={styles.explanation}>{children}</div></details>
 </article>;
}

type ExistingAttention={label:string;title:string;detail:string;tone:string;href:string};
const sourceLabel=(source:string)=>source.replaceAll('_',' ');
const actionLabel=(source:ManagementAlert['source'])=>({BED_REVENUE:'Review Bed Revenue',BAR_REVENUE:'Review Bar',WEEKLY_REVENUE:'Review comparison',BAR_DISCOUNT:'Review discounts',HOSTELWORLD_REPUTATION:'Review reputation',GUEST_CONDUCT:'Review case',REQUIREMENT:'Open Requirement'})[source];
/** Presentation only: callers retain the existing evaluator, order and scope. */
export function ManagementAttentionView({alerts,conditions,existing,error}:{alerts:ManagementAlert[];conditions:ManagementAlertCondition[];existing:ExistingAttention[];error:string}){
 const count=alerts.length+existing.length;
 return <section className={`card ${styles.surface}`} data-management-attention="true">
  <div className={`cardhead ${styles.heading}`}><h3>Management alerts &amp; attention</h3>{count>0&&<span>{count} to review</span>}</div>
  <div className={styles.list}>
   {alerts.map(alert=><AttentionRow key={alert.id} alertId={alert.id} severity={alert.severity} category={sourceLabel(alert.source)} title={alert.fact} owner={alert.owner} freshness={alert.freshness} qualification={alert.source==='BAR_DISCOUNT'?'This rate alone does not establish misconduct or loss.':undefined} action={<a href={alert.href}>{actionLabel(alert.source)} <span aria-hidden="true">→</span></a>}><p><strong>Impact:</strong> {alert.impact}</p><p><strong>Action:</strong> {alert.action}</p></AttentionRow>)}
   {existing.map(reason=><AttentionRow key={`${reason.label}-${reason.title}`} severity={reason.tone} category={reason.label} title={reason.title} action={<a href={reason.href}>Review source <span aria-hidden="true">→</span></a>}><p>{reason.detail}</p></AttentionRow>)}
  </div>
  {error&&<p className={styles.unavailable} role="alert">Alert information unavailable · {error}</p>}
  {conditions.length>0&&<details className={styles.sourceDetails} data-management-alert-conditions="true"><summary>Source coverage · {conditions.length} not established</summary><div>{conditions.map(condition=><p key={condition.id}><a href={condition.href}>{condition.label}</a> · {condition.freshness} · {condition.reason}</p>)}</div></details>}
  {!count&&!conditions.length&&!error&&<p className={styles.clear}>No management-review condition is currently established.</p>}
  <div className={styles.footer}><details className={styles.sourceDetails}><summary>About these alerts</summary><p>These alerts follow their underlying records. There is no separate acknowledgement action; resolving the source item clears its alert.</p></details><a href="/operations/automation">Open Control Queue <span aria-hidden="true">→</span></a></div>
 </section>;
}
