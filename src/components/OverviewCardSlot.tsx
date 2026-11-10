import type {ReactNode} from 'react';
import styles from './OverviewCardSlot.module.css';

/** Stable dashboard geometry; loading, data and failure fill the same authorized slot. */
export function OverviewCardSlot({name,children,busy=false}:{name:string;children:ReactNode;busy?:boolean}){
 return <div className={`${styles.slot} ${styles[name]||''}`} data-overview-slot={name} aria-busy={busy}><div className={styles.content}>{children}</div></div>;
}
