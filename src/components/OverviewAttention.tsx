import type {ManagementAlert,ManagementAlertCondition} from '@/domain/management-alerts';
import styles from './OverviewAttention.module.css';

type ExistingAttention={label:string;title:string;detail:string;tone:string;href:string};
const sourceLabel=(source:string)=>source.replaceAll('_',' ');
const actionLabel=(source:ManagementAlert['source'])=>({BED_REVENUE:'Review Bed Revenue',BAR_REVENUE:'Review Bar',WEEKLY_REVENUE:'Review comparison',BAR_DISCOUNT:'Review discounts',HOSTELWORLD_REPUTATION:'Review reputation',GUEST_CONDUCT:'Review case',REQUIREMENT:'Open Requirement'})[source];

/** Existing ordered source facts, not a second work register or decision policy. */
export function ManagementAttentionView({alerts,conditions,existing,error}:{alerts:ManagementAlert[];conditions:ManagementAlertCondition[];existing:ExistingAttention[];error:string}){
 const count=alerts.length+existing.length;
 return <section className={`card ${styles.surface}`} data-management-attention="true">
  <div className={`cardhead ${styles.heading}`}><h3>Management review</h3>{count>0&&<span>{count} to review</span>}</div>
  <div className={styles.reviews}>
   {alerts.map(alert=><article key={alert.id} data-management-alert={alert.id} className={styles.review}>
    <span className={styles.status} data-severity={alert.severity}><i aria-hidden="true"/>{sourceLabel(alert.severity)}</span>
    <div className={styles.fact}><strong>{alert.fact}</strong><span>{alert.owner} · {alert.freshness}</span>{alert.source==='BAR_DISCOUNT'&&<small>This rate alone does not establish misconduct or loss.</small>}</div>
    <a className={styles.action} href={alert.href}>{actionLabel(alert.source)} <span aria-hidden="true">→</span></a>
   </article>)}
   {existing.map(reason=><article key={`${reason.label}-${reason.title}`} className={styles.review}><span className={styles.status} data-severity={reason.tone}><i aria-hidden="true"/>{sourceLabel(reason.tone)}</span><div className={styles.fact}><strong>{reason.title}</strong><span>{reason.label}</span></div><a className={styles.action} href={reason.href}>Review source <span aria-hidden="true">→</span></a></article>)}
  </div>
  {error&&<p className={styles.unavailable} role="alert">Alert information unavailable · {error}</p>}
  {conditions.length>0&&<div className={styles.coverage} data-management-alert-conditions="true"><b>Source coverage</b>{conditions.map(condition=><span key={condition.id}>{condition.label} · {condition.freshness}</span>)}</div>}
  {!count&&!conditions.length&&!error&&<p className={styles.clear}>No management-review condition is currently established.</p>}
  <details className={styles.details}><summary>Review &amp; source details</summary><div className={styles.explanation}>
   {alerts.map(alert=><div className={styles.detailRow} key={alert.id}><h4>{alert.fact}</h4><p><b>{sourceLabel(alert.source)}</b> · {alert.owner} · {alert.freshness}</p><p><b>Impact:</b> {alert.impact}</p><p><b>Action:</b> {alert.action}</p><a href={alert.href}>{actionLabel(alert.source)} →</a></div>)}
   {existing.map(reason=><div className={styles.detailRow} key={`${reason.label}-${reason.title}`}><h4>{reason.title}</h4><p>{reason.detail}</p><a href={reason.href}>Review source →</a></div>)}
   {conditions.map(condition=><p key={condition.id}><a href={condition.href}>{condition.label}</a> · {condition.freshness} · {condition.reason}</p>)}
   <p>These alerts follow their underlying records. There is no separate acknowledgement action; resolving the source item clears its alert.</p><a href="/operations/automation">Open Control Queue →</a>
  </div></details>
 </section>;
}
