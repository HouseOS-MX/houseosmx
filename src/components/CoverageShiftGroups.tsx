import {Fragment,type ReactNode} from 'react';
import type {CoverageShift} from '@/domain/staff-overview';
import {StaffIdentity} from './StaffIdentity';
import styles from './HouseCoverageLayout.module.css';

/** Display grouping only. Every authorized assignment remains a separate segment. */
export function CoverageShiftGroups({rows,photoSurface,renderShift}:{rows:CoverageShift[];photoSurface:'COVERAGE'|'SCHEDULE';renderShift:(row:CoverageShift,showIdentity:boolean)=>ReactNode}){
 const groups:CoverageShift[][]=[],byContext=new Map<string,CoverageShift[]>();
 for(const row of rows){
  // A shared name is not identity evidence. Undated or unbound records stay separate.
  const key=row.personId&&row.date&&row.function&&row.position?JSON.stringify([row.personId,row.date,row.function,row.position,row.templateSlotId??null]):null;
  const existing=key?byContext.get(key):undefined;
  if(existing)existing.push(row);else{const group=[row];groups.push(group);if(key)byContext.set(key,group);}
 }
 return <>{groups.map((segments,index)=>{
  const first=segments[0];
  return segments.length===1?<Fragment key={first.id+':'+index}>{renderShift(first,true)}</Fragment>:<div className={styles.shiftGroup} data-coverage-split-shifts key={first.id+':'+index}>
   <StaffIdentity personId={first.personId} name={first.person} surface={photoSurface} context={first.id}/>
   <small className={styles.shiftRole}>{first.position}</small>
   <div className={styles.shiftSegments}>{segments.map((row,i)=><Fragment key={row.id+':'+i}>{renderShift(row,false)}</Fragment>)}</div>
  </div>;
 })}</>;
}
