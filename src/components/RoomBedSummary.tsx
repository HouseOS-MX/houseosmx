import type {MapBedFact} from '@/domain/overview-room-map';
import {HouseMapStatusIcon} from './HouseMapStatus';
import styles from './HouseMapStatus.module.css';

function occupancyText(beds:MapBedFact[]){
 const guests=beds.filter(bed=>bed.occupancy==='OCCUPIED').length;
 const vacant=beds.filter(bed=>bed.occupancy==='VACANT').length;
 const unknown=beds.length-guests-vacant;
 if(beds.length===1)return guests?'Guest':vacant?'Vacant':'Occupancy unknown';
 return [guests&&guests+' occupied',vacant&&vacant+' vacant',unknown&&unknown+' unknown'].filter(Boolean).join(' · ');
}

export function RoomBedSummary({room,beds=[],hold}:{room:{id:string;name:string};beds?:MapBedFact[];hold?:string}){
 const verified=beds.filter(bed=>bed.verified===true).length;
 const known=beds.length>0&&beds.every(bed=>bed.verified!==null);
 const title=room.id.replace('room-','').padStart(2,'0')+' - '+room.name;
 const occupancy=beds.length?occupancyText(beds):'Occupancy unknown';
 const inspected=known?(verified===0?'No inspection saved today':beds.length===1?'Verified today':verified+'/'+beds.length+' verified today'):'Inspection unknown';
 return <><b className={styles.roomName}>{title}</b><span className={styles.bedStatus}>{occupancy}</span>
  <span className={styles.bedStatus}>{verified>0&&<HouseMapStatusIcon status="READY" decorative/>}{inspected}</span>
  {(beds.length>1||hold)&&<details className={styles.bedDetails}><summary>{hold?'Beds and holds':'Beds'}</summary>
   {beds.map(bed=><div key={bed.id}>{bed.name} · {bed.occupancy==='OCCUPIED'?'Guest':bed.occupancy==='VACANT'?'Vacant':'Occupancy unknown'} · {bed.verified===null?'Inspection unknown':bed.verified?'Verified today':'No inspection saved today'}</div>)}
   {hold&&<div>{hold}</div>}
  </details>}</>;
}

