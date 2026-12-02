import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getNationalityReport} from "@/server/nationality-report";
import {getNationalityHistoryReport} from '@/server/nationality-history';
import {nationalityHistoryDates} from '@/domain/nationality-history';

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"cache-control":"no-store"};
export async function GET(request:Request){
  const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers});
  if(!await userHasPermissionResolved(user,"TOOLS_REPORTS"))return permissionDenied("TOOLS_REPORTS");
  if(!await userHasPermissionResolved(user,"REPORT_GUEST_VIEW"))return permissionDenied("REPORT_GUEST_VIEW");
  const query=new URL(request.url).searchParams,today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let start:string|null=null,end:string|null=null;
  if(query.size){
    const keys=[...query.keys()];
    if(new Set(keys).size!==keys.length||keys.some(key=>!['date','startDate','endDate'].includes(key))||query.has('date')&&(query.has('startDate')||query.has('endDate')))return Response.json({ok:false,error:'Choose a single date or an inclusive date range.'},{status:400,headers});
    start=query.get('date')??query.get('startDate');end=query.get('date')??query.get('endDate');
    try{if(!start||!end)throw new Error('Choose both dates.');nationalityHistoryDates(start,end,today)}catch{return Response.json({ok:false,error:'Choose valid dates in order, no later than today, up to 366 days.'},{status:400,headers})}
  }
  try{return Response.json(start&&end?{ok:true,history:await getNationalityHistoryReport(start,end,today)}:{ok:true,report:await getNationalityReport()},{headers})}
  catch{return Response.json({ok:false,error:start?"NATIONALITY SOURCE UNAVAILABLE · Selected saved daily aggregates could not be read.":"NATIONALITY SOURCE UNAVAILABLE · Current canonical population could not be established."},{status:502,headers})}
}
