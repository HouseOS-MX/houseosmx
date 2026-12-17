import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser,permissionDenied} from '@/server/access-control';
import {hasPropertyAccess,hasPermission} from '@/config/access/permissions';
import {dobDates} from '@/domain/daily-dob';
import {readDailyDob} from '@/server/daily-dob';
import {HOUSE_TIME_ZONE} from '@/domain/operating-day';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
const failure=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});
const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';

export async function GET(request:Request){
  try{
    const user=await sessionUser((await cookies()).get('houseos_session')?.value);
    if(!user)return failure('Sign in to view DOB capture.',401);
    const profile=await resolvedAccessProfileForUser(user);
    if(!profile||!hasPropertyAccess(profile,property))return failure('Property access required.',403);
    for(const key of ['TOOLS_REPORTS','REPORT_GUEST_VIEW'] as const){
      if(!hasPermission(profile,key))return permissionDenied(key);
    }
    const query=new URL(request.url).searchParams;
    if(query.size!==2||!query.has('from')||!query.has('to'))return failure('Choose a start and end date.',400);
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    let dates;
    try{dates=dobDates(query.get('from')!,query.get('to')!,today);}
    catch{return failure('Select up to 31 calendar days through today.',400);}
    const days=await readDailyDob(dates,property,today);
    return Response.json({ok:true,days,today},{headers});
  }catch{return failure('Could not read the saved check-ins and DOB records. Please try again.',503);}
}
