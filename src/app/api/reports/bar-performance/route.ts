import {readAirportWeather} from '@/server/bar-regional-weather';
import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {BAR_REPORT_PROPERTY,canReadBarPerformance,barReportDates,previousWeekdays} from '@/domain/bar-performance-report';
import {getBarPerformanceReport} from '@/server/bar-performance-report';
import {readBarReference} from '@/server/bar-performance-reference';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get('houseos_session')?.value);
 if(!user)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers});
 if(!canReadBarPerformance(await resolvedAccessProfileForUser(user)))return Response.json({ok:false,error:'Authorized financial, guest, event and operational reporting access is required.'},{status:403,headers});
 const q=new URL(request.url).searchParams,start=q.get('startDate')??'',end=q.get('endDate')??'',property=q.get('propertyId'),compareStart=q.get('compareStartDate'),compareEnd=q.get('compareEndDate'),compare=q.has('compareStartDate')||q.has('compareEndDate');
 const weather=q.get('weatherOnly')==='1'&&!compare;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 try{
  if(property!==BAR_REPORT_PROPERTY||q.size!==(compare?5:weather?4:3)||new Set(q.keys()).size!==q.size||[...q.keys()].some(k=>!(weather&&k==='weatherOnly')&&!['startDate','endDate','propertyId','compareStartDate','compareEndDate'].includes(k)))throw Error('Choose Apapacho and complete date range(s).');
  barReportDates(start,end,today);
  if(compare)barReportDates(compareStart??'',compareEnd??'',today);
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:'Invalid selection.'},{status:400,headers});}
 try{
  if(weather){
   const hours=await readAirportWeather(start,end);
   return Response.json({ok:true,start,end,hours,readAt:new Date().toISOString()},{headers});
  }
  const reference=await readBarReference(),first=getBarPerformanceReport(start,end,today,reference);
  if(!compare){
   const prior=previousWeekdays(start,end);
   // A missing benchmark must never hide the selected night's saved report.
   const [report,weekdayBaseline]=await Promise.all([first,
    getBarPerformanceReport(prior.start,prior.end,today,reference)
     .then(p=>({...p,comparisons:[]})).catch(()=>null)]);
   return Response.json({ok:true,report:{...report,weekdayBaseline}},{headers});
  }
  const second=start===compareStart&&end===compareEnd?first:getBarPerformanceReport(compareStart!,compareEnd!,today,reference);
  const [a,b]=await Promise.all([first,second]);
  return Response.json({ok:true,report:{...a,comparison:b}},{headers});
 }
 catch{return Response.json({ok:false,error:weather?'Regional weather unavailable.': 'Saved Bar Performance sources are unavailable. No refresh or record change was attempted.'},{status:502,headers});}
}
