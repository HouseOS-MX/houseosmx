/** Dashboard activity counts accommodation segments, never whole-booking status. */
export type CloudbedsActivity={arrivalUnits:number|null;pendingArrivalUnits:number|null;departureUnits:number|null;pendingDepartureUnits:number|null;inHouseUnits:number|null;inHouseGuests:number|null};
type Row=Record<string,unknown>;
const row=(v:unknown):Row|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Row:null;
const date=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:null;
const count=(v:unknown)=>((typeof v==="number"||typeof v==="string"&&v.trim()!=="")&&Number.isSafeInteger(Number(v))&&Number(v)>=0)?Number(v):null;
function population(reservations:unknown[],today:string,kind:"arrival"|"departure"|"inHouse"){
 let total=0,pending=0,guests=0,complete=!!date(today),guestComplete=true;const seen=new Map<string,string>();
 for(const value of reservations){const reservation=row(value);if(!reservation){complete=false;continue;}
  if(["canceled","cancelled","no_show"].includes(String(reservation.status).toLowerCase()))continue;
  if(!Array.isArray(reservation.rooms)||reservation.rooms.length===0){complete=false;continue;}
  for(const value of reservation.rooms){const room=row(value);if(!room){complete=false;continue;}
   if(room.roomStatus==="cancelled"||room.roomStatus==="canceled")continue;
   const start=date(room.roomCheckIn),end=date(room.roomCheckOut),status=room.roomStatus;
   if(!start||!end||end<start||!["in_house","checked_out","not_checked_in"].includes(String(status))){complete=false;continue;}
   const matches=kind==="arrival"?start===today:kind==="departure"?end===today:status==="in_house"&&start<=today&&end>=today;

   // A room move may share a sub-reservation but has distinct room/date segments.
   const id=room.reservationRoomID??room.subReservationID;
   if(id===undefined||id===null||id===""||!reservation.reservationID){complete=false;continue;}
   const key=JSON.stringify([reservation.reservationID,id,start,end]);
   const evidence=JSON.stringify([room.roomID??null,status,count(room.adults),count(room.children)]); const previous=seen.get(key); if(previous!==undefined){if(previous!==evidence)complete=false;continue;} seen.set(key,evidence);if(!matches)continue;total++;
   if(kind==="arrival"&&status==="not_checked_in"||kind==="departure"&&status==="in_house")pending++;
   const adults=count(room.adults),children=count(room.children);
   if(adults===null||children===null)guestComplete=false;else guests+=adults+children;
  }
 }
 return{total:complete?total:null,pending:complete?pending:null,guests:complete&&guestComplete?guests:null};
}
export function cloudbedsActivity(today:string,arrivals:unknown[],departures:unknown[],inHouse:unknown[]):CloudbedsActivity{
 const a=population(arrivals,today,"arrival"),d=population(departures,today,"departure"),h=population(inHouse,today,"inHouse");
 return{arrivalUnits:a.total,pendingArrivalUnits:a.pending,departureUnits:d.total,pendingDepartureUnits:d.pending,inHouseUnits:h.total,inHouseGuests:h.guests};
}
