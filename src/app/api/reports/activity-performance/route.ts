import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {canReadActivityPerformance,canReadActivityOutcomes} from '@/domain/activity-performance-access';
import {activityWindow} from '@/domain/activity-performance';
import {mexicoCalendarDate} from '@/server/parrot-date-coverage';
import {readActivityPerformance} from '@/server/activity-performance';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store',vary:'Cookie'};
const failure=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});

export async function GET(request:Request){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return failure('Sign in to view this report.',401);
  const query=new URL(request.url).searchParams;
  const profile=await resolvedAccessProfileForUser(user);
  const financial=canReadActivityPerformance(profile);
  const details=query.get('details')==='1';
  const outcomes=details&&canReadActivityOutcomes(profile);
  if(!financial&&!outcomes)return failure('Activity Performance access required.',403);
  const range=query.get('range'),date=query.get('date'),today=mexicoCalendarDate(new Date())!;
  if(query.size!==(details?3:2)||!date||(range!=='week'&&range!=='month'&&range!=='weekEnding'))return failure('Choose a week or month.',400);
  try{
   if(activityWindow(range,date).start>today||(range==='weekEnding'&&date>today))return failure('Choose a current or past period.',400);
  }catch{return failure('Choose a valid date.',400)}
  return Response.json(await readActivityPerformance(range,date,today,outcomes?{financial}:undefined),{headers});
 }catch{return failure('Activity Performance unavailable. Try again.',503)}
}
