import {answer,failure,manager,report,unavailable} from '@/server/time-clock';
import {canReadAttendance,localClock} from '@/domain/time-clock';
import {periodError} from '@/domain/attendance-period';
import {addScheduleDays,weekStartForDate} from '@/domain/schedule-roster';
export const runtime='nodejs';
export async function GET(request:Request){
 try{
  const actor=await manager();
  if(!actor||!canReadAttendance(actor.user.role,actor.profile))return failure('Management report access required.',403);
  const q=new URL(request.url).searchParams;
  if(q.has('from')||q.has('to')){
   if(q.has('week'))return failure('Choose either a week or a date range.');
   const period={from:q.get('from')??'',to:q.get('to')??''};
   const error=periodError(period);
   return error?failure(error):answer(await report(period));
  }
  // Existing links and older clients still request a Monday.
  const week=q.get('week')??localClock(new Date()).week;
  if(periodError({from:week,to:week})||weekStartForDate(week)!==week)return failure('Choose the Monday of a valid week.');
  const period={from:week,to:addScheduleDays(week,6)};
  return periodError(period)?failure('Choose a valid week.'):answer(await report(period));
 }catch{return unavailable();}
}
