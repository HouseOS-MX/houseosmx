"use client";
import Link from 'next/link';
import {PageHeader} from '@/components/Primitives';
import {apapacho} from '@/config/properties/apapacho';
import {useTurnoverRoomMap} from '@/lib/use-turnover-room-map';
import type {RoomMapStatus} from '@/domain/overview-room-map';

const roomNumber=(id:string)=>id.replace('room-','').padStart(2,'0');
const unitClass=(status:RoomMapStatus)=>status==='READY'?'ready':status==='OCCUPIED'?'stay':status==='INSPECTION_DUE'?'inspect':['TURNOVER_DUE','CLEANING'].includes(status)?'turn':'risk';
export default function HouseMapPage(){
 const {source,rows,units}=useTurnoverRoomMap();
 const byFloor=[1,2,3].map(floor=>({floor,rooms:apapacho.rooms.filter(room=>room.floor===floor)}));
 return <div className="page"><PageHeader eyebrow="Operations · Physical House" title="Clickable House Map" right={<>room → bed → exact operating state<br/>Physical occupancy + authorized inspection truth</>}/>
  {source.state!=='CURRENT'&&<section className="card"><p className="policy">Current readiness is not confirmed. Navigation remains available; unavailable or expired evidence never supplies Ready.</p></section>}
  <div className="grid">{byFloor.map(group=><section className="card" key={group.floor}><div className="cardhead"><h3>Floor {group.floor}</h3><span>{group.rooms.length} ROOMS</span></div><div className="room-control">{group.rooms.map(room=>{
   const row=rows.find(value=>value.room.id===room.id),status=row?.status||'UNKNOWN';
   const beds=units.filter(unit=>unit.roomId===room.id).sort((a,b)=>(a.bedNumber||999)-(b.bedNumber||999));
   return <div className={'room-unit '+status.toLowerCase().replaceAll('_','-')} key={room.id}>
    <Link href={'/operations/rooms/'+room.id} style={{textDecoration:'none',color:'inherit',display:'block'}} aria-label={'Open Room '+roomNumber(room.id)+' '+room.name}>
     <div className="rhead"><b>{roomNumber(room.id)}</b><span>{status.replaceAll('_',' ')}</span></div><div className="rname">{room.name}</div>
     <p className="room-readiness-label">{row?.readinessLabel||'Readiness unavailable'}</p><div className="room-foot"><span>{room.kind}</span><span>{beds.length?beds.length+' UNITS':'N/A'}</span></div>
    </Link>
    {room.kind==='DORM'&&<div className="bed-dots" style={{marginTop:8}}>{beds.length?beds.map(unit=>unit.bedNumber?<Link key={unit.unitId} className={'bed-dot '+unitClass(unit.status)} href={'/operations/rooms/'+room.id+'?bed='+unit.bedNumber} title={'Bed '+unit.bedNumber+' · '+unit.label} aria-label={'Bed '+unit.bedNumber+' · '+unit.label}>{unit.bedNumber}</Link>:<span key={unit.unitId} className="bed-dot risk" title="Exact bed mapping unavailable">?</span>):<span className="bed-dot">N/A</span>}</div>}
   </div>;
  })}</div></section>)}
  <section className="card"><div className="rule"><strong>PHYSICAL NAVIGATION RULE</strong><p>Room tiles navigate to the logical room. Bed dots navigate to the exact mapped physical unit. Occupancy and holds take precedence. Blue indicates Awaiting inspection; only a real authorized inspection can make a turnover Ready.</p></div><div className="actions"><Link className="btn" href="/operations/rooms">Living House</Link><Link className="btn" href="/operations/housekeeping">Housekeeping</Link></div></section></div>
 </div>;
}
