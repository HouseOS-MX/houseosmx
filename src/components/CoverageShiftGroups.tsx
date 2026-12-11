import {Fragment,type ReactNode} from 'react';
import type {CoverageShift} from '@/domain/staff-overview';
import {validStaffIdentifier} from '@/domain/staff-identity';
import {scheduleInterval} from '@/domain/schedule-roster';
import {StaffIdentity} from './StaffIdentity';
import {ApapachoOnCallIndicator} from './ApapachoOnCallIndicator';
import styles from './HouseCoverageLayout.module.css';

export const isBarback=(row:CoverageShift)=>row.function==='Bar'&&/^bar\s*back(?:\s*·\s*.+)?$/i.test(row.position.trim());

/** Display grouping only. Every authorized assignment remains a separate segment. */
export function CoverageShiftGroups({rows,photoSurface,renderShift,groupAcrossDates=false,renderSegments}:{rows:CoverageShift[];photoSurface:'COVERAGE'|'SCHEDULE';renderShift:(row:CoverageShift,showIdentity:boolean)=>ReactNode;groupAcrossDates?:boolean;renderSegments?:(rows:CoverageShift[])=>ReactNode}){
 const groups:CoverageShift[][]=[],byContext=new Map<string,CoverageShift[]>();
 const acrossDates=(row:CoverageShift)=>groupAcrossDates||isBarback(row);
 for(const row of rows){
  // A shared name is not identity evidence. Undated or unbound records stay separate.
  const key=validStaffIdentifier(row.personId)&&row.date&&row.function.trim()&&row.position.trim()&&scheduleInterval({...row,date:row.date})?JSON.stringify([row.personId,acrossDates(row)?null:row.date,row.function]):null;
  const existing=key?byContext.get(key):undefined;
  if(existing)existing.push(row);else{const group=[row];groups.push(group);if(key)byContext.set(key,group);}
 }
 return <>{groups.map((original,index)=>{
  const segments=acrossDates(original[0])?original.slice().sort((a,b)=>scheduleInterval({...a,date:a.date!})!.start-scheduleInterval({...b,date:b.date!})!.start):original;
  const first=segments[0];
  return segments.length===1?<Fragment key={first.id+':'+index}>{renderShift(first,true)}</Fragment>:<div className={`${styles.shiftGroup}${renderSegments?' '+styles.compactGroup:''}`} data-coverage-split-shifts key={first.id+':'+index}>
   <StaffIdentity personId={first.personId} name={first.person} surface={photoSurface} context={first.id} nameSuffix={<ApapachoOnCallIndicator personId={first.personId}/>}/>
   <div className={styles.shiftSegments}>{renderSegments?renderSegments(segments):segments.map((row,i)=><Fragment key={row.id+':'+i}>{renderShift(row,false)}</Fragment>)}</div>
  </div>;
 })}</>;
}
