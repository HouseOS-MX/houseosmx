import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {BAR_REPORT_PROPERTY} from '@/domain/bar-performance-access';
import {localDate} from '@/domain/house-scorecard';
import {learningRanges} from '@/domain/learning-report';
import {readLearningReport} from '@/server/learning-report';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
const fail=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});

export async function GET(request:Request){
  try{
    const user=await sessionUser((await cookies()).get('houseos_session')?.value);
    if(!user)return fail('Sign in to view this report.',401);
    const profile=await resolvedAccessProfileForUser(user);
    if(!profile||profile.frontDeskOnly||!hasPermission(profile,'TOOLS_REPORTS')||!hasPropertyAccess(profile,BAR_REPORT_PROPERTY)||
       (process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY||
       (process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()!=='MXN')return fail('Apapacho Reports access required.',403);
    const q=new URL(request.url).searchParams,period=q.get('range'),date=q.get('date'),now=new Date();
    if(q.size!==2||!date||(period!=='week'&&period!=='month'))return fail('Choose a week or month.',400);
    try{learningRanges(period,date,localDate(now))}catch{return fail('Choose a valid period through yesterday in Mexico City.',400)}
    return Response.json(await readLearningReport(profile,user.role,period,date,now),{headers});
  }catch{return fail('Learning Report unavailable. Try again.',503)}
}
