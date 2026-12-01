import {isApapachoOnCall247} from '@/config/properties/apapacho-on-call';
import styles from './StaffIdentity.module.css';
/** Identity-bound designation only; it is neither scheduled time nor attendance. */
export function ApapachoOnCallIndicator({personId}:{personId:unknown}){
 return isApapachoOnCall247(personId)?<span className={styles.onCallDot} role="img" aria-label="On call 24/7" title="On call 24/7"/>:null;
}
