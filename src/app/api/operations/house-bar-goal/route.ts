import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser,permissionDenied} from '@/server/access-control';
import {staffOverviewAccess,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {getFastParrotWeekSnapshot} from '@/server/parrot-week-fast';
import {LIVE_REFRESH_MS,LIVE_RETAIN_MS,sourceAge} from '@/server/live-source-policy';
import {barDailyGoal} from '@/domain/bar-goals';
import {evaluateBarLivePace} from '@/domain/bar-live-pace';
import {mexicoServiceDate} from '@/domain/wave2';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const unavailable=()=>Response.json({ok:false},{status:503,headers});
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

// Expose only the rounded daily ratio and pace to House Condition viewers.
// The Bar financial routes and their permission checks stay separate.
export async function GET(){
 const user=await sessionUser((await cookies()).get('houseos_session')?.value);
 if(!user)return Response.json({ok:false},{status:401,headers});
 const profile=await resolvedAccessProfileForUser(user);
 if(!staffOverviewAccess(profile).condition||
    (process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY)!==STAFF_OVERVIEW_PROPERTY)return permissionDenied('HOUSE_STATE_VIEW');
 try{
  const week=await getFastParrotWeekSnapshot();
  const date=mexicoServiceDate(),day=week.days.find(d=>d.date===date);
  const age=sourceAge(week.asOf);
  if(age>LIVE_RETAIN_MS||mexicoServiceDate(new Date(week.asOf))!==date||
     !day||day.revenue===null||!Number.isFinite(day.revenue)||
     (day.sourceState??day.status)!=='LIVE'||day.status!=='LIVE')return unavailable();
  const goal=barDailyGoal(date),pct=Math.max(0,100*day.revenue/goal);
  const stale=week.freshness==='STALE'||age>LIVE_REFRESH_MS;
  const {state}=evaluateBarLivePace({revenue:day.revenue,localTime:clock.format(new Date(week.asOf)),dailyTarget:goal,model:week.paceModel??null});
  const pace=stale?'STALE':pct>=100||state==='ON_PACE'?'ON_PACE':state==='WATCH'||state==='AT_RISK'?'BEHIND':'UNKNOWN';
  return Response.json({ok:true,date,asOf:week.asOf,percent:Number(pct.toFixed(1)),pace},{headers});
 }catch{return unavailable()}
}
