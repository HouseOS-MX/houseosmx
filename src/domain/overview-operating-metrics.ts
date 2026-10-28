import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {assessAccommodationKpi,assessUntargetedOverviewMetric,type KpiAssessment,type KpiEvidence} from './overview-kpi-performance';

export type OverviewOperatingMetric={label:string;value:string;meta:string;assessment:KpiAssessment};

/** The Overview's existing operational facts and eligibility, with no financial fields. */
export function overviewOperatingMetrics(today:CloudbedsTodaySnapshot,current:boolean,period:'TODAY'|'YESTERDAY'):OverviewOperatingMetric[]{
 const activity=today.activity,counts=today.counts;
 const evidence:KpiEvidence={source:'Cloudbeds live PMS',date:today.date,asOf:today.asOf,freshness:current?'LIVE':'UNAVAILABLE',complete:Boolean(activity),phase:period==='TODAY'?'OPEN':'CLOSED'};
 const rows=[
  {label:'Occupancy',number:counts.occupancyPct,value:`${counts.occupancyPct}%`,meta:`Cloudbeds dashboard · ${counts.bookedUnits} occupied/booked units`},
  {label:'Guests in house',number:activity?.inHouseGuests,value:activity?.inHouseGuests==null?'Not available yet':String(activity.inHouseGuests),meta:activity?.inHouseUnits==null?'Room-level guest evidence unavailable':`${activity.inHouseUnits} checked-in rooms/beds · room-level guest counts`},
  {label:'Arrivals today',number:activity?.arrivalGuests,value:activity?.arrivalGuests==null?'Not available yet':String(activity.arrivalGuests),meta:activity?.diagnostics.arrivals.state==='INCOMPLETE'?`${activity.diagnostics.arrivals.unresolvedRecords} Cloudbeds arrival record${activity.diagnostics.arrivals.unresolvedRecords===1?' is':'s are'} unresolved`:activity?.pendingArrivalGuests==null?'Guest-level arrival evidence unavailable':`${activity.arrivalUnits} accommodation segment${activity.arrivalUnits===1?'':'s'} · ${activity.pendingArrivalGuests} guest${activity.pendingArrivalGuests===1?'':'s'} still to check in${activity.diagnostics.arrivals.unassignedUnits?` · ${activity.diagnostics.arrivals.unassignedUnits} unassigned`:''}`},
  {label:'Departures today',number:activity?.departureGuests,value:activity?.departureGuests==null?'Not available yet':String(activity.departureGuests),meta:activity?.diagnostics.departures.state==='INCOMPLETE'?`${activity.diagnostics.departures.unresolvedRecords} Cloudbeds departure record${activity.diagnostics.departures.unresolvedRecords===1?' is':'s are'} unresolved`:activity?.pendingDepartureGuests==null?'Guest-level departure evidence unavailable':`${activity.departureUnits} accommodation segment${activity.departureUnits===1?'':'s'} · ${activity.pendingDepartureGuests} guest${activity.pendingDepartureGuests===1?'':'s'} remaining${activity.extendedDepartureGuests?` · ${activity.extendedDepartureGuests} extended`:''}${activity.diagnostics.departures.unassignedUnits?` · ${activity.diagnostics.departures.unassignedUnits} unassigned`:''}`},
 ];
 return rows.map(row=>({label:period==='YESTERDAY'?row.label.replace(' today',''):row.label,value:row.value,meta:row.meta,assessment:row.label==='Occupancy'?assessAccommodationKpi('Occupancy',today.date,row.number,{...evidence,complete:evidence.complete&&counts.occupancyEstimated===false&&[counts.bookedUnits,counts.availableUnits].every(value=>Number.isInteger(value)&&value>=0)&&counts.availableUnits>0&&counts.bookedUnits<=counts.availableUnits},period):assessUntargetedOverviewMetric(row.label,today.date,row.number,evidence)}));
}
