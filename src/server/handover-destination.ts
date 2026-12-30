import {createHash} from 'node:crypto';

// Keep PMS references, task IDs and personal assignment keys out of browser
// history. This identifies a row only. The native screen authorizes access.
export function destination(kind:'shift'|'lesson'|'cleaning'|'inspection',...keys:string[]){
 return '#handover-'+kind+'-'+createHash('sha256').update(JSON.stringify(keys)).digest('hex');
}
