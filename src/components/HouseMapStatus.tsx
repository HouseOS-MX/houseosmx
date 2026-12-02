import type {ReactNode} from 'react';
import styles from './HouseMapStatus.module.css';

const labels: Record<string, string> = {
  OCCUPIED: 'Occupied', READY: 'Verified ready', TURNOVER_DUE: 'Turnover due',
  DIRTY: 'Dirty', CLEANING: 'Cleaning', INSPECTION_DUE: 'Awaiting inspection',
  AT_RISK: 'At risk', BLOCKED: 'Blocked', VACANT: 'Vacant', UNKNOWN: 'Unknown',
};

/** Presentation only: callers supply the existing, independently governed primary state. */
export function HouseMapStatusIcon({status,area=false,decorative=false}: {status: string;area?: boolean;decorative?: boolean}) {
  let shape: ReactNode;
  let tone = styles.neutral;
  switch (status) {
    case 'OCCUPIED':
      tone = styles.green;
      shape = <><circle cx="12" cy="7" r="3.5" fill="currentColor" stroke="none"/><path d="M4.5 21c0-5.3 2.8-8.5 7.5-8.5s7.5 3.2 7.5 8.5Z" fill="currentColor" stroke="none"/></>;
      break;
    case 'READY':
      tone = styles.green;
      shape = <path d="m4.5 12 5 5L20 6.5" strokeWidth="3"/>;
      break;
    case 'TURNOVER_DUE': case 'DIRTY':
      tone = styles.blue;
      shape = <><path d="M19.5 8A8 8 0 0 0 5 6.5L2.5 10M4.5 16A8 8 0 0 0 19 17.5l2.5-3.5"/><path d="M2.5 5.5V10H7M21.5 18.5V14H17"/></>;
      break;
    case 'CLEANING':
      tone = styles.blue;
      shape = <><path d="m13 13 7.5-9.5a1.4 1.4 0 0 0-2-2L9 11M8.5 10.5l5 5M3 16c3-4 5-5 8-2s1 6-2 7H2c2-1 2-3 1-5Z"/><path d="m6 16 3 3"/></>;
      break;
    case 'INSPECTION_DUE':
      tone = styles.blue;
      shape = <><path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>;
      break;
    case 'AT_RISK':
      tone = styles.amber;
      shape = <><path d="m12 2 10 19H2Z" fill="currentColor" strokeLinejoin="round"/><path d="M12 8v5" stroke="var(--paper2)"/><circle cx="12" cy="17" r="1" fill="var(--paper2)" stroke="none"/></>;
      break;
    case 'BLOCKED':
      tone = styles.red;
      shape = <><path d="m8 2-6 6v8l6 6h8l6-6V8l-6-6Z" fill="currentColor" stroke="none"/><path d="M7 12h10" stroke="var(--paper2)" strokeWidth="2.5"/></>;
      break;
    case 'VACANT':
      shape = <circle cx="12" cy="12" r="9"/>;
      break;
    default:
      shape = <><circle cx="12" cy="12" r="9"/><path d="M9.5 8.5a2.5 2.5 0 1 1 4.3 1.7c-1.1.7-1.8 1.1-1.8 2.8"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/></>;
  }
  return <span className={`${styles.icon} ${tone}`} role={decorative ? undefined : 'img'} aria-label={decorative ? undefined : area && status === 'READY' ? 'Ready' : labels[status] || 'Unknown'} aria-hidden={decorative || undefined} data-room-primary-state={status}>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{shape}</svg>
  </span>;
}

export function HouseMapLegend() {
  return <div className={styles.legend} aria-label="House map status legend">
    {['OCCUPIED', 'READY', 'TURNOVER_DUE', 'CLEANING', 'INSPECTION_DUE', 'AT_RISK', 'BLOCKED', 'UNKNOWN'].map(status =>
      <span className={styles.legendItem} key={status}><HouseMapStatusIcon status={status} decorative/><span>{status === 'UNKNOWN' ? 'Vacant / unknown' : labels[status]}</span></span>)}
  </div>;
}
