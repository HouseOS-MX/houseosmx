'use client';
import {useEffect,useRef,useSyncExternalStore} from 'react';
import {getClientSecuritySnapshot,getServerSecuritySnapshot,subscribeClientSecurity} from '@/lib/client-security-context';
import {operatingDateFor} from '@/domain/operating-day';
import {apapacho} from '@/config/properties/apapacho';
import {bedReviewReason, INVENTORY_MAP_PROPERTY, inventoryMapLabels, inventoryMapCurrent, type InventoryMap, type InventoryMapUnit, type InventoryMapRoom} from '@/domain/house-inventory-map-presentation';
import styles from './HouseInventoryMap.module.css';

const floorLabels=['','Reception · rooms · bathrooms','Coworking · terrace · storage','Rooms · bathrooms · storage','Rooftop bar · terrace · bathrooms · kitchen'];
const bedNumber=(unit:InventoryMapUnit)=>unit.bedNumber===null?'':String(unit.bedNumber).padStart(2,'0');
function unitState(unit:InventoryMapUnit,now:number) {
 if(unit.cloudbedsBlock)return 'BLOCKED';
 if(unit.state==='ASSIGNED'||bedReviewReason(unit))return 'UNKNOWN';
 // A local hold restricts assignment. Only Cloudbeds determines the block color.
 if(unit.houseHold || unit.state==='BLOCKED'){
  return unit.occupancy==='OCCUPIED'||(unit.occupancy===undefined&&unit.state==='OCCUPIED')?'OCCUPIED':'UNKNOWN';
 }
 return unit.inspectionChange && now>=unit.inspectionChange.at ? unit.inspectionChange.state : unit.state;
}
function Figure() {
 return <svg viewBox="0 0 80 84" aria-hidden="true"><use href="/icons/house-inventory-person.svg#solid"/></svg>;
}
function VolunteerRoom({name}:{name:string}){
 return <article className={styles.room} data-room-id="room-11" aria-label="Room 11 · 8 permanent volunteer places">
  <h4><b>11</b> {name}</h4>
  <div className={styles.units} aria-hidden="true">{Array.from({length:8},(_,index)=>
   <span className={styles.unit+' '+styles.OCCUPIED} key={index}><Figure/><span className={styles.number}>{String(index+1).padStart(2,'0')}</span></span>
  )}</div>
 </article>;
}
function UnconfirmedRoomHold({row}:{row:InventoryMapRoom}) {
 const beds=row.units.filter(unit=>unit.houseHold).map(bedNumber).filter(Boolean);
 return <small>House OS hold{row.houseHold?' · room':beds.length?' · '+beds.join(', '):''}</small>;
}
function Unit({unit,privateRoom,now,historical=false}:{historical?:boolean;unit:InventoryMapUnit;privateRoom:boolean;now:number}) {
 const state=unitState(unit,now);
 const location=privateRoom?'Private room':unit.bedNumber===null?'Bed number unconfirmed':'Bed '+unit.bedNumber;
 const label=[location,historical&&'Last confirmed',inventoryMapLabels[state],bedReviewReason(unit)&&'Do not enter',...(!unit.inspectionChange||now<unit.inspectionChange.at?[unit.reason]:[]),unit.houseHold&&'House OS hold',unit.cloudbedsBlock&&'Cloudbeds block',!historical&&unit.inspectedToday&&'inspected today'].filter(Boolean).join(' · ');
 return <span className={styles.unit+' '+styles[state]+(historical?' '+styles.historical:'')} role="img" aria-label={label} data-state={historical?'LAST_CONFIRMED':state} data-unit-id={unit.unitId}>
  {state==='UNKNOWN'?<span className={styles.unavailable}>{unit.houseHold||bedReviewReason(unit)?'Hold':'N/A'}</span>:
   privateRoom?<span className={styles.privatePair}><Figure/><Figure/></span>:<Figure/>}
  {!privateRoom&&<span className={styles.number}>{bedNumber(unit)||'—'}</span>}
 </span>;
}
type RoofArea={name:string;status:string;note:string};
function Rooftop({areas}:{areas?:RoofArea[]|null}) {
 return <section className={styles.floor} aria-label="Floor 4"><header><b>4F</b><span>{floorLabels[4]}</span></header>
  <div className={styles.areas}>{['Bar','Terrace','Bathrooms','Kitchen'].map(name=>{
   const area=areas?.find(a=>a.name.toLowerCase()===name.toLowerCase());
   return <article key={name}><b>{name}</b><span>{area?area.status.replaceAll('_',' ')+' · '+area.note:'Area state unconfirmed'}</span></article>;
  })}</div></section>;
}
export function HouseInventoryMap({map,now,rooftop,refreshUnavailable=false,canInspect=false}:{canInspect?:boolean;refreshUnavailable?:boolean;map:InventoryMap|null|undefined;now:number;rooftop?:RoofArea[]|null}) {
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const last=useRef<{generation:number;map:InventoryMap}|null>(null);
 const data=map?.propertyId===INVENTORY_MAP_PROPERTY&&security.phase!=='SIGNED_OUT'&&security.phase!=='PAUSED'?map:null;
 const keepDuringGap=refreshUnavailable&&!map&&security.phase==='VERIFIED';
 const prior=(data||keepDuringGap)&&last.current?.generation===security.generation?last.current.map:null;
 const older=Boolean(data&&prior&&prior.date===data.date&&(
  Date.parse(data.asOf)<Date.parse(prior.asOf)||
  prior.workRevision!==undefined&&(data.workRevision===undefined||data.workRevision<prior.workRevision)
 ));
 const current=Boolean(data?.current&&!older&&inventoryMapCurrent(data,now));
 useEffect(()=>{
  if(!data&&!keepDuringGap)last.current=null;
  else if(data&&current)last.current={generation:security.generation,map:data};
 },[data,current,security.generation,keepDuringGap]);
 const stamp=Date.parse(data?.asOf||''),confirmation=Date.parse(data?.confirmedAt||'');
 const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const sameDay=(date:string)=>date===calendar||date===operatingDateFor(new Date(now));
 const dated=data&&sameDay(data.date)&&stamp<=confirmation&&confirmation<=now?data:null;
 const recorded=dated&&(dated.current||dated.observedOccupancy||dated.rooms.some(r=>r.units.some(u=>u.state!=='UNKNOWN')))?dated:null;
 const history=prior&&sameDay(prior.date)&&(!data?.date||data.date===prior.date)?prior:recorded;
 const layout=current?data:history;
 const snapshotTime=Date.parse(history?.asOf||'');
 const displayTime=(at:number)=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(at);
 const observed=dated?.observedOccupancy;
 return <section className={styles.map} aria-label="House inventory map">
  {!current&&<div role="status" className={styles.notice}><strong>Current unit evidence is unconfirmed.</strong>
   {history&&<p>Last confirmed · {displayTime(snapshotTime)} CDMX · Check current readiness before assigning a bed.</p>}
   {observed&&now-stamp<=15*60000&&<p>Last Cloudbeds count · {displayTime(stamp)} CDMX · {observed.occupied} occupied · {observed.vacant} vacant{observed.unknown?' · '+observed.unknown+' unknown':''}</p>}
   {!layout&&data?.rooms.filter(r=>r.houseHold||r.units.some(u=>u.houseHold)).map(r=><div className={styles.held} data-room-id={r.roomId} aria-label={r.roomId+' · House OS hold · release prohibited'} key={r.roomId}><b>Room {r.roomId.slice(5).padStart(2,'0')}</b><UnconfirmedRoomHold row={r}/></div>)}
  </div>}
  {layout&&<>
  <div className={styles.legend} aria-label="Map legend">{(Object.keys(inventoryMapLabels) as (keyof typeof inventoryMapLabels)[]).filter(state=>state!=='UNKNOWN').map(state=><span className={styles.legendItem} key={state}><span className={styles[state]}><Figure/></span>{inventoryMapLabels[state]}</span>)}</div>
  <div className={styles.floors}>{[1,2,3].map(floor=><section className={styles.floor} aria-label={'Floor '+floor} key={floor}>
   <header><b>{floor}F</b><span>{floorLabels[floor]}</span></header>
   <div className={styles.rooms}>{apapacho.rooms.filter(r=>r.floor===floor).map(room=>{
    if(room.id==='room-11')return <VolunteerRoom key={room.id} name={room.name}/>;
    const row=layout.rooms.find(r=>r.roomId===room.id);
    const latest=data?.rooms.find(r=>r.roomId===room.id);
    const figures=row?.units.map(unit=>{
     const newest=latest?.units.find(u=>u.unitId===unit.unitId);
     const held=latest?.houseHold||newest?.houseHold;
     return {unit:held?{...unit,houseHold:true,inspectedToday:current&&unit.inspectedToday}:unit,historical:!current&&Boolean(history)};
    })??[];
    const number=room.id.slice(5).padStart(2,'0');
    const states=figures.map(f=>f.historical?'LAST_CONFIRMED':unitState(f.unit,now)).join(' · ')||'UNKNOWN · inventory mapping unconfirmed';
    return <article className={styles.room} aria-label={'Room '+room.id.slice(5)+' · '+states} data-room-id={room.id} key={room.id}>
     <h4><b>{number}</b> {room.name.replace(/^Privada–/,'')}</h4>
     {figures.length?<div className={styles.units}>{figures.map(({unit,historical})=><Unit key={unit.unitId} unit={unit} historical={historical} now={historical?snapshotTime:now} privateRoom={room.kind==='PRIVATE'}/>)}</div>:<small>Inventory mapping unconfirmed</small>}
     {current&&canInspect&&security.phase==='VERIFIED'&&figures.map(({unit})=>{
       if(unitState(unit,now)!=='INSPECTION'||!unit.inspectionAnchor||!/^#handover-inspection-[a-f0-9]{64}$/.test(unit.inspectionAnchor))return null;
       const name=room.kind==='PRIVATE'?'Inspect room':'Inspect bed '+bedNumber(unit);
       return <a className={styles.inspect} key={unit.unitId} aria-label={name+' · Room '+number} href={'/app'+unit.inspectionAnchor}>{name}</a>;
     })}
     {figures.map(({unit})=>{
       const reason=bedReviewReason(unit);
       return reason?<small className={styles.review} key={unit.unitId}>{room.kind==='PRIVATE'?'Room':'Bed '+bedNumber(unit)} · {reason} · Do not enter</small>:null;
     })}
    </article>;
   })}</div>
  </section>)}<Rooftop areas={rooftop}/></div>
  </>}
  {Boolean(data?.unlocatedHolds)&&<small>{data?.unlocatedHolds} recorded House OS holds awaiting unit mapping. </small>}
  {layout&&layout.unplacedUnits>0&&<small>{layout.unplacedUnits} source units lack exact room/bed mapping.</small>}
 </section>;
}
