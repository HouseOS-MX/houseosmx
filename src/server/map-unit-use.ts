import {createHash} from 'node:crypto';

// Keep only the latest physical use per unit. Historical guest and reservation
// details do not belong in the staff-facing PMS snapshot.
export type UnitUse = {date:string;stay:string|null;segment:string|null};
export type MapUseHistory = {from:string;through:string;units:Record<string,UnitUse>};
type Row = Record<string,unknown>;
export const useTag=(value:string)=>createHash('sha256').update(value).digest('hex');
const validDate=(value:unknown):value is string=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const phase=(value:unknown)=>String(value??'').toLowerCase().replaceAll(' ','_').replaceAll('-','_');

export function mergeUnitUses(target:Record<string,UnitUse>, updates:Record<string,UnitUse>){
  for(const [id,use] of Object.entries(updates)){
    const old=target[id];
    if(!old||old.date<use.date)target[id]=use;
    else if(old.date===use.date && (old.segment!==use.segment||old.stay!==use.stay))target[id]={date:use.date,stay:null,segment:null};
  }
}

// A future assignment has not used the bed. A checked-out segment on a split
// reservation has, even if another segment of the booking is still checked in.
export function completedUnitUses(rows:Row[],from:string,through:string):Record<string,UnitUse>{
  const units:Record<string,UnitUse>={};
  for(const booking of rows){
    if(!Array.isArray(booking.rooms)||!booking.rooms.length){
      if(['cancelled','canceled','no_show'].includes(phase(booking.status)))continue;
      throw Error('Missing room stay history.');
    }
    for(const segment of booking.rooms){
      const state=phase(segment?.roomStatus);
      if(['not_checked_in','no_show','cancelled','canceled','in_house'].includes(state))continue;
      if(state!=='checked_out'||!validDate(segment.roomCheckOut))throw Error('Incomplete room stay history.');
      if(segment.roomCheckOut<from||segment.roomCheckOut>through)continue;
      const id=String(segment.roomID??'').trim();
      const segmentId=String(segment.reservationRoomID??segment.subReservationID??'').trim();
      if(!id||!segmentId||!booking.reservationID||!validDate(segment.roomCheckIn))throw Error('Unmapped room stay history.');
      const stay=String(booking.reservationID);
      mergeUnitUses(units,{[id]:{date:segment.roomCheckOut,stay:useTag(stay),segment:useTag(JSON.stringify([stay,segmentId,segment.roomCheckIn]))}});
    }
  }
  return units;
}
