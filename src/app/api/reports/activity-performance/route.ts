import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {canReadActivityPerformance} from '@/domain/activity-performance-access';
import {activityWindow} from '@/domain/activity-performance';
import {mexicoCalendarDate} from '@/server/parrot-date-coverage';
import {readActivityPerformance} from '@/server/activity-performance';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
const failure=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});

export async function GET(request:Request){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return failure('Sign in to view this report.',401);
  if(!canReadActivityPerformance(await resolvedAccessProfileForUser(user)))return failure('Event and financial report access required.',403);
  const query=new URL(request.url).searchParams;
  const range=query.get('range'),date=query.get('date'),today=mexicoCalendarDate(new Date())!;
  if(query.size!==2||!date||(range!=='week'&&range!=='month'))return failure('Choose a week or month.',400);
  try{
   if(activityWindow(range,date).start>today)return failure('Choose a current or past period.',400);
  }catch{return failure('Choose a valid date.',400)}
  return Response.json(await readActivityPerformance(range,date,today),{headers});
 }catch{return failure('Calendar or Bar sales unavailable. Try again.',503)}
}
