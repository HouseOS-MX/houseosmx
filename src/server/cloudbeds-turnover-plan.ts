import {cloudbedsDepartureSubjects} from "@/server/cloudbeds-departures";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";

export type CloudbedsTurnoverPlan={
 ok:true;
 source:"CLOUDBEDS_PMS";
 date:string;
 asOf:string;
 scheduledUnits:number;
 plannedUnits:number;
 releasedUnits:number;
 pendingDepartureUnits:number;
 extendedUnits:number;
};

/**
 * Planned turnover demand starts from every physical departure unit scheduled
 * for the operating date. A confirmed extension removes that unit from today's
 * plan. Only DEPARTED units are released into the Cleaning workflow; OVERDUE
 * units remain planned but physically unavailable to Cleaning.
 */
export async function getCloudbedsTurnoverPlan():Promise<CloudbedsTurnoverPlan>{
 const canonical=await getCanonicalCloudbedsToday();
 const snapshot=canonical.data;
 const subjects=cloudbedsDepartureSubjects(snapshot);
 const extendedUnits=subjects.filter(subject=>subject.state==="EXTENDED").length;
 const releasedUnits=subjects.filter(subject=>subject.state==="DEPARTED").length;
 const pendingDepartureUnits=subjects.filter(subject=>subject.state==="OVERDUE").length;
 const scheduledUnits=subjects.length;
 const plannedUnits=Math.max(0,scheduledUnits-extendedUnits);
 return{
  ok:true,
  source:"CLOUDBEDS_PMS",
  date:snapshot.date,
  asOf:snapshot.asOf,
  scheduledUnits,
  plannedUnits,
  releasedUnits,
  pendingDepartureUnits,
  extendedUnits,
 };
}
