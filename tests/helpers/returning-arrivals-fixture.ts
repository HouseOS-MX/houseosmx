import {projectReturningArrivals,type ArrivalProjectionInput} from '@/domain/returning-arrivals';
import type {CloudbedsGuestIntelligence} from '@/server/cloudbeds-guest-intelligence';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
export const arrivalDay='2026-12-03',arrivalAt='2026-12-03T18:00:00.000Z',arrivalProperty='8335835769864192';
export function arrivalInput(guests:unknown[]=[],date=arrivalDay,at=arrivalAt):ArrivalProjectionInput{
 const rows=(guests as any[]).map(g=>({status:'confirmed',...g,checkIn:date,checkOut:g.checkOut||'2026-12-06',...(g.returning!==null?{returningHistory:g.returningHistory||{checkedAt:at,confirmedAt:at}}:{})}));
 const stays=[...new Map(rows.map(g=>[g.reservationID,{reservationID:g.reservationID,guestName:g.guestName,guestCount:1,guestCountEstimated:false,status:g.status,checkIn:g.checkIn,checkOut:g.checkOut,occupiedUnits:1,roomID:null,roomName:null,assignedRooms:[],estimatedArrivalTime:null}])).values()];
 const today:CloudbedsTodaySnapshot={ok:true,source:'cloudbeds',date,asOf:at,property:{id:arrivalProperty,name:'Synthetic Apapacho'},counts:{arrivals:stays.length,inHouseReservations:0,departures:0,arrivalUnits:stays.length,pendingArrivalUnits:stays.length,departureUnits:0,pendingDepartureUnits:0,inHouseGuests:0,occupiedUnits:0,availableUnits:0,bookedUnits:stays.length,configuredBedCapacity:0,liveRoomUnits:0,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:false,dirtyUnits:0,vacantDirtyUnits:0},arrivals:stays,inHouse:[],departures:[],rooms:[],housekeeping:[]};
 return{date,propertyId:arrivalProperty,now:Date.parse(at),today,guests:{date,asOf:at,source:'CLOUDBEDS_PMS',returningHistoryPropertyID:arrivalProperty,returningGuestsBasis:'COMPLETED_PRIOR_GUEST_ID_STAYS',guests:rows} as CloudbedsGuestIntelligence};
}
export const arrivalView=(guests:unknown[]=[],date=arrivalDay,at=arrivalAt)=>projectReturningArrivals(arrivalInput(guests,date,at));
