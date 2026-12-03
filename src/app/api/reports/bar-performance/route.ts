import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {BAR_REPORT_PROPERTY,canReadBarPerformance,barReportDates} from '@/domain/bar-performance-report';
import {getBarPerformanceReport} from '@/server/bar-performance-report';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get('houseos_session')?.value);
 if(!user)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers});
 if(!canReadBarPerformance(await resolvedAccessProfileForUser(user)))return Response.json({ok:false,error:'Authorized financial, guest, event and operational reporting access is required.'},{status:403,headers});
 const q=new URL(request.url).searchParams,start=q.get('startDate')??'',end=q.get('endDate')??'',property=q.get('propertyId');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 try{
  if(property!==BAR_REPORT_PROPERTY||q.size!==3||new Set(q.keys()).size!==3||[...q.keys()].some(k=>!['startDate','endDate','propertyId'].includes(k)))throw Error('Choose Apapacho and one date range.');
  barReportDates(start,end,today);
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:'Invalid selection.'},{status:400,headers});}
 try{return Response.json({ok:true,report:await getBarPerformanceReport(start,end,today)},{headers});}
 catch{return Response.json({ok:false,error:'Saved Bar Performance sources are unavailable. No refresh or record change was attempted.'},{status:502,headers});}
}
