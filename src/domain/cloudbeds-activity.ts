/** Front Desk population truth derived from Cloudbeds accommodation segments. */
export type CloudbedsActivityDiagnostics={state:"COMPLETE"|"INCOMPLETE";unresolvedRecords:number;unassignedUnits:number;excludedReservations:number};
export type CloudbedsActivity={
 /** Exact physical segments due today, excluding continuations and unused allocations. */
 checkoutUnitIds?:string[];
 unusedDepartureUnitIds?:string[];
 /** One physical ID per assigned pending segment. Repeated IDs indicate competing assignments. */
 pendingArrivalUnitIds?:string[]|null;
 /** Explicitly unassigned pending segments still count towards pendingArrivalUnits. */
 unassignedPendingArrivalUnits?:number;
 /** Confirmed arrivals from earlier dates whose assigned room stay is still open. */
 lateArrivalUnitIds?:string[]|null;
 /** Current in-house segments by physical unit. A repeated ID retains a possible double assignment. */
 inHouseUnitIds?:string[]|null;
 arrivalGuests:number|null;pendingArrivalGuests:number|null;departureGuests:number|null;pendingDepartureGuests:number|null;
 arrivalUnits:number|null;pendingArrivalUnits:number|null;departureUnits:number|null;pendingDepartureUnits:number|null;
 extendedDepartureGuests:number|null;extendedDepartureUnits:number;inHouseUnits:number|null;inHouseGuests:number|null;
 diagnostics:{arrivals:CloudbedsActivityDiagnostics;departures:CloudbedsActivityDiagnostics;inHouse:CloudbedsActivityDiagnostics};
};
type Row=Record<string,unknown>;
type Kind="arrival"|"departure"|"inHouse"|"lateArrival"|"closedDay";
type Segment={key:string;reservationID:string;roomID:string|null;start:string;end:string;status:string;guests:number|null};
type Population={segments:Segment[];units:number|null;guests:number|null;pendingUnits:number|null;pendingGuests:number|null;diagnostics:CloudbedsActivityDiagnostics};
const row=(value:unknown):Row|null=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const date=(value:unknown)=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value?value:null;
const count=(value:unknown)=>((typeof value==="number"||typeof value==="string"&&value.trim()!=="")&&Number.isSafeInteger(Number(value))&&Number(value)>=0)?Number(value):null;
const status=(value:unknown)=>String(value??"").trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
const cancelled=(value:unknown)=>["canceled","cancelled","no_show"].includes(status(value));
const pending=(kind:Kind,value:string)=>kind==="arrival"?value==="not_checked_in":kind==="departure"?value==="in_house":false;

function population(reservations:unknown[],today:string,kind:Kind):Population{
 let unitComplete=Boolean(date(today)),guestComplete=Boolean(date(today)),unresolvedRecords=0,unassignedUnits=0,excludedReservations=0;
 const segments:Segment[]=[];const seen=new Map<string,string>();
 for(const value of reservations){
  const reservation=row(value);
  if(!reservation){unitComplete=false;guestComplete=false;unresolvedRecords++;continue;}
  if(cancelled(reservation.status)){excludedReservations++;continue;}
  if(kind==="lateArrival"&&!["confirmed","checked_in"].includes(status(reservation.status)))continue;
  if(!Array.isArray(reservation.rooms)||reservation.rooms.length===0){unitComplete=false;guestComplete=false;unresolvedRecords++;continue;}
  for(const value of reservation.rooms){
   const room=row(value);
   if(!room){unitComplete=false;guestComplete=false;unresolvedRecords++;continue;}
   if(cancelled(room.roomStatus))continue;
   const start=date(room.roomCheckIn),end=date(room.roomCheckOut),roomStatus=status(room.roomStatus);
   if(!start||!end||end<start||!["in_house","checked_out","not_checked_in"].includes(roomStatus)){unitComplete=false;guestComplete=false;unresolvedRecords++;continue;}
   const matches=kind==="closedDay"?start<=today&&end>=today:kind==="lateArrival"?roomStatus==="not_checked_in"&&start<today&&end>today:
    kind==="arrival"?start===today:kind==="departure"?end===today:roomStatus==="in_house"&&start<=today&&end>=today;
   const id=room.reservationRoomID??room.subReservationID, reservationID=String(reservation.reservationID??"").trim();
   if(id===undefined||id===null||id===""||!reservationID){unitComplete=false;guestComplete=false;unresolvedRecords++;continue;}
   const key=JSON.stringify([reservationID,id,start,end]);
   const adults=count(room.adults),children=count(room.children),roomID=room.roomID===undefined||room.roomID===null||room.roomID===""?null:String(room.roomID);
   const guestCount=adults===null||children===null||adults+children<1?null:adults+children;
   const evidence=JSON.stringify([roomID,roomStatus,adults,children]),previous=seen.get(key);
   if(previous!==undefined){if(previous!==evidence){unitComplete=false;guestComplete=false;unresolvedRecords++;}continue;}
   seen.set(key,evidence);if(!matches)continue;
   if(roomID===null)unassignedUnits++;
   if(guestCount===null){guestComplete=false;unresolvedRecords++;}
   segments.push({key,reservationID,roomID,start,end,status:roomStatus,guests:guestCount});
  }
 }
 const pendingSegments=segments.filter(segment=>pending(kind,segment.status));
 const sumGuests=(values:Segment[])=>values.reduce((sum,segment)=>sum+(segment.guests??0),0);
 const diagnostics:CloudbedsActivityDiagnostics={state:unitComplete&&guestComplete?"COMPLETE":"INCOMPLETE",unresolvedRecords,unassignedUnits,excludedReservations};
 return{segments,units:unitComplete?segments.length:null,guests:unitComplete&&guestComplete?sumGuests(segments):null,pendingUnits:unitComplete?pendingSegments.length:null,pendingGuests:unitComplete&&guestComplete?sumGuests(pendingSegments):null,diagnostics};
}

/** Completed room stays only. Count adults and children, excluding unused allocations. */
export function closedGuestCounts(day:string,reservations:unknown[]){
 const result=population(reservations,day,"closedDay");
 if(result.diagnostics.state!=="COMPLETE")throw Error("Incomplete historical Cloudbeds room population.");
 const used=result.segments.filter(s=>s.status==="in_house"||s.status==="checked_out");
 const sum=(segments:Segment[])=>segments.reduce((n,s)=>n+s.guests!,0);
 return {
  guests:sum(used.filter(s=>s.end>day)),
  arrivals:sum(used.filter(s=>s.start===day)),
  departures:sum(used.filter(s=>s.end===day&&s.status==="checked_out"))
 };
}

function continuationFor(departure:Segment,current:Segment[],today:string){
 const matches=current.filter(segment=>segment.status==="in_house"&&segment.end>today&&(
  departure.roomID!==null&&segment.roomID===departure.roomID||departure.roomID===null&&segment.roomID===null&&segment.reservationID===departure.reservationID
 ));
 return matches.length===1?matches[0]:null;
}

export function cloudbedsActivity(today:string,arrivals:unknown[],departures:unknown[],inHouse:unknown[],lateReservations?:unknown[]|null):CloudbedsActivity{
 const arrival=population(arrivals,today,"arrival"),departure=population(departures,today,"departure"),current=population(inHouse,today,"inHouse");
 const pendingDepartures=departure.segments.filter(segment=>segment.status==="in_house");
 const extended=pendingDepartures.filter(segment=>continuationFor(segment,current.segments,today));
 const extendedKeys=new Set(extended.map(segment=>segment.key)),remaining=pendingDepartures.filter(segment=>!extendedKeys.has(segment.key));
 const departureComplete=departure.diagnostics.state==="COMPLETE"&&current.diagnostics.state==="COMPLETE";
 const pendingArrivals=arrival.segments.filter(segment=>pending("arrival",segment.status));
 const assignedIds=pendingArrivals.flatMap(segment=>segment.roomID?.trim()&&segment.end>today?[segment.roomID]:[]);
 const unassignedPending=pendingArrivals.filter(segment=>segment.roomID===null&&segment.end>today).length;
 const inHouseIds=current.segments.flatMap(segment=>segment.roomID?.trim()?[segment.roomID]:[]);
 const late=lateReservations?population([...lateReservations,...inHouse],today,"lateArrival"):null;
 const lateIds=late?.segments.flatMap(segment=>segment.roomID?.trim()?[segment.roomID]:[]);
 return{
  checkoutUnitIds:[...remaining,...departure.segments.filter(s=>s.status==="checked_out")].flatMap(s=>s.roomID?[s.roomID]:[]),
  unusedDepartureUnitIds:departure.segments.flatMap(s=>s.roomID&&s.status==="not_checked_in"&&s.start<today?[s.roomID]:[]),
  ...(lateReservations!==undefined&&{lateArrivalUnitIds:late&&lateIds&&lateIds.length+late.diagnostics.unassignedUnits===late.units?lateIds:null}),
  inHouseUnitIds:inHouseIds.length===current.units?inHouseIds:null,
  pendingArrivalUnitIds:assignedIds.length+unassignedPending===arrival.pendingUnits?assignedIds:null,
  ...(unassignedPending>0&&{unassignedPendingArrivalUnits:unassignedPending}),
  arrivalGuests:arrival.guests,pendingArrivalGuests:arrival.pendingGuests,departureGuests:departure.guests,
  pendingDepartureGuests:departureComplete?remaining.reduce((sum,segment)=>sum+(segment.guests??0),0):null,
  arrivalUnits:arrival.units,pendingArrivalUnits:arrival.pendingUnits,departureUnits:departure.units,pendingDepartureUnits:departureComplete?remaining.length:null,
  extendedDepartureGuests:departureComplete?extended.reduce((sum,segment)=>sum+(segment.guests??0),0):null,extendedDepartureUnits:extended.length,
  inHouseUnits:current.units,inHouseGuests:current.guests,
  diagnostics:{arrivals:arrival.diagnostics,departures:departureComplete?departure.diagnostics:{...departure.diagnostics,state:"INCOMPLETE",unresolvedRecords:departure.diagnostics.unresolvedRecords+current.diagnostics.unresolvedRecords},inHouse:current.diagnostics},
 };
}
