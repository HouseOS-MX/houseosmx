import {apapacho} from '@/config/properties/apapacho';
import {INVENTORY_MAP_PROPERTY, inventoryMapLabels, inventoryMapCurrent, type InventoryMap, type InventoryMapState, type InventoryMapUnit, type InventoryMapRoom} from '@/domain/house-inventory-map-presentation';
import styles from './HouseInventoryMap.module.css';

const floorLabels=['','Reception · rooms · bathrooms','Coworking · terrace · storage','Rooms · bathrooms · storage','Rooftop bar · terrace · bathrooms · kitchen'];
const bedNumber=(unit:InventoryMapUnit)=>unit.bedNumber===null?'':String(unit.bedNumber).padStart(2,'0');
function unitState(unit:InventoryMapUnit,now:number) {
 if(unit.houseHold || unit.cloudbedsBlock)return 'BLOCKED';
 return unit.inspectionChange && now>=unit.inspectionChange.at ? unit.inspectionChange.state : unit.state;
}
function Figure({state}:{state:InventoryMapState}) {
 if(state==='UNKNOWN')return <span className={styles.unknown} aria-hidden="true">?</span>;
 return <svg viewBox="0 0 80 84" aria-hidden="true"><use href={'/icons/house-inventory-person.svg#'+(state==='CLEANING'?'hollow':'solid')}/></svg>;
}
function RoomFacts({row,current}:{row:InventoryMapRoom;current:boolean}) {
 const lists=[
  {label:'House OS hold',units:row.units.filter(u=>u.houseHold),whole:row.houseHold},
  {label:'Cloudbeds block',units:row.units.filter(u=>current&&u.cloudbedsBlock)},
  {label:'Vacant · readiness unknown',units:row.units.filter(u=>current&&u.state==='UNKNOWN'&&u.occupancy==='VACANT'&&!u.houseHold&&!u.cloudbedsBlock)},
  {label:'Occupied',units:row.units.filter(u=>current&&u.occupancy==='OCCUPIED'&&(u.cloudbedsBlock||u.houseHold))},
  {label:'Inspected today',units:row.units.filter(u=>current&&u.inspectedToday)}
 ];
 return <>{lists.map(({label,units,whole})=>{
  if(!whole&&!units.length)return null;
  const beds=units.map(bedNumber).filter(Boolean);
  return <small className={styles.fact} key={label}>{label}{whole?' · room':beds.length?' · '+beds.join(', '):''}</small>;
 })}</>;
}
function Unit({unit,privateRoom,now}:{unit:InventoryMapUnit;privateRoom:boolean;now:number}) {
 const state=unitState(unit,now);
 const location=privateRoom?'Private room':unit.bedNumber===null?'Bed number unconfirmed':'Bed '+unit.bedNumber;
 const label=[location,inventoryMapLabels[state],...(!unit.inspectionChange||now<unit.inspectionChange.at?[unit.reason]:[]),unit.houseHold&&'House OS hold',unit.cloudbedsBlock&&'Cloudbeds block',unit.inspectedToday&&'inspected today'].filter(Boolean).join(' · ');
 return <span className={styles.unit+' '+styles[state]} role="img" aria-label={label} data-state={state} data-unit-id={unit.unitId}>
  <Figure state={state}/>{!privateRoom&&<span className={styles.number}>{bedNumber(unit)||'—'}</span>}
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
export function HouseInventoryMap({map,now,rooftop}:{map:InventoryMap|null|undefined;now:number;rooftop?:RoofArea[]|null}) {
 const data=map?.propertyId===INVENTORY_MAP_PROPERTY?map:null;
 if(!data?.current||!inventoryMapCurrent(data,now)){
  const observed=data?.observedOccupancy, stamp=Date.parse(data?.asOf||''),confirmed=Date.parse(data?.confirmedAt||'');
  const recent=stamp<=confirmed&&confirmed<=now&&now-stamp<=15*60000;
  return <section className={styles.map} aria-label="House inventory map">
   <div role="status" className={styles.notice}><strong>Current unit evidence is unconfirmed.</strong>
    {recent&&observed&&<p>Last Cloudbeds count · {new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(stamp)} CDMX · {observed.occupied} occupied · {observed.vacant} vacant{observed.unknown?' · '+observed.unknown+' unknown':''}</p>}
    {data?.rooms.filter(r=>r.houseHold||r.units.some(u=>u.houseHold)).map(r=><div className={styles.held} data-room-id={r.roomId} aria-label={r.roomId+' · BLOCKED · House OS hold · release prohibited'} key={r.roomId}><b>Room {r.roomId.replace('room-','').padStart(2,'0')}</b><RoomFacts row={r} current={false}/></div>)}
    {Boolean(data?.unlocatedHolds)&&<small>{data?.unlocatedHolds} recorded House OS holds awaiting unit mapping.</small>}
   </div>{rooftop?.length?<Rooftop areas={rooftop}/>:null}
  </section>;
 }
 return <section className={styles.map} aria-label="House inventory map">
  <div className={styles.legend} aria-label="Map legend">{(Object.keys(inventoryMapLabels) as InventoryMapState[]).map(state=><span className={styles.legendItem} key={state}><span className={styles[state]}><Figure state={state}/></span>{inventoryMapLabels[state]}</span>)}</div>
  <div className={styles.floors}>{[1,2,3].map(floor=><section className={styles.floor} aria-label={'Floor '+floor} key={floor}>
   <header><b>{floor}F</b><span>{floorLabels[floor]}</span></header>
   <div className={styles.rooms}>{apapacho.rooms.filter(r=>r.floor===floor).map(room=>{
    const row=data.rooms.find(r=>r.roomId===room.id);
    const number=room.id.slice(5).padStart(2,'0');
    const states=row?.houseHold?'BLOCKED · House OS hold · release prohibited':row?.units.map(u=>unitState(u,now)).join(' · ')||'UNKNOWN · inventory mapping unconfirmed';
    return <article className={styles.room} aria-label={'Room '+room.id.slice(5)+' · '+states} data-room-id={room.id} key={room.id}>
     <h4><b>{number}</b> {room.name.replace(/^Privada–/,'')}</h4>
     {row?.units.length?<div className={styles.units}>{row.units.map(unit=><Unit key={unit.unitId} unit={unit} now={now} privateRoom={room.kind==='PRIVATE'}/>)}</div>:<small>Inventory mapping unconfirmed</small>}
     {row&&<RoomFacts row={row} current/>}
    </article>;
   })}</div>
  </section>)}<Rooftop areas={rooftop}/></div>
  {Boolean(data.unlocatedHolds)&&<small>{data.unlocatedHolds} recorded House OS holds awaiting unit mapping. </small>}
  {data.unplacedUnits>0&&<small>{data.unplacedUnits} source units lack exact room/bed mapping.</small>}
 </section>;
}
