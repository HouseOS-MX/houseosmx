import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission} from '@/config/access/permissions';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {BAR_REPORT_PROPERTY,barReportDates} from '@/domain/bar-performance-report';
import {localDate,reviewWeek} from '@/domain/house-scorecard';
import {readScorecard} from '@/server/house-scorecard';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
const fail=(status:number,error:string)=>Response.json({ok:false,error},{status,headers});

export async function GET(request:Request){
  try{
    const user=await sessionUser((await cookies()).get('houseos_session')?.value);
    if(!user)return fail(401,'Sign in to view the House Scorecard.');
    const profile=await resolvedAccessProfileForUser(user);
    if(!profile||!canReadHouseScorecard(profile)||(process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY||
      (process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()!=='MXN')return fail(403,'Apapacho reporting access required.');
    const q=new URL(request.url).searchParams,now=new Date(),today=localDate(now);
    if(q.size!==0&&(q.size!==2||!q.has('from')||!q.has('to')))return fail(400,'Choose one start and end date.');
    const {from,to}=q.size?{from:q.get('from')!,to:q.get('to')!}:reviewWeek(today);
    try{barReportDates(from,to,today)}catch{return fail(400,'Choose up to 31 consecutive dates through today in Mexico City.')}
    const report=await readScorecard(from,to,{
      moments:hasPermission(profile,'GUEST_MOMENTS_VIEW'),
      manager:hasPermission(profile,'HOUSE_MANAGER_DAILY'),
      schedule:(['SCHEDULE_PROPERTY_VIEW','TOOLS_SCHEDULE','TOOLS'] as const).some(p=>hasPermission(profile,p)),
      inspections:hasPermission(profile,'REPORT_HOUSEKEEPING_VIEW'),briefs:hasPermission(profile,'DAILY_BRIEFING'),
      notes:hasPermission(profile,'GUEST_SENSITIVE_DATA')
    },now);
    return Response.json({ok:true,report,canExport:hasPermission(profile,'REPORT_EXPORT')},{headers});
  }catch{return fail(503,'Scorecard unavailable. Try again.')}
}
