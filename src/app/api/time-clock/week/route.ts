import {answer,failure,manager,report,unavailable} from '@/server/time-clock';
import {canReadAttendance,localClock} from '@/domain/time-clock';
import {weekStartForDate} from '@/domain/schedule-roster';
export const runtime='nodejs';
export async function GET(request:Request){
 try{
  const actor=await manager();
  if(!actor||!canReadAttendance(actor.user.role,actor.profile))return failure('Management report access required.',403);
  const week=new URL(request.url).searchParams.get('week')??localClock(new Date()).week;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(week)||!Number.isFinite(Date.parse(week))||new Date(week).toISOString().slice(0,10)!==week||weekStartForDate(week)!==week)return failure('Choose the Monday of a valid week.');
  return answer(await report(week));
 }catch{return unavailable();}
}
