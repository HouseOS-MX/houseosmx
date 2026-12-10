import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {canReadBedInspections,inspectionDays} from '@/domain/bed-inspection-report';
import {readBedInspections} from '@/server/bed-inspection-report';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
export async function GET(request:Request){
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return Response.json({error:'Sign in to view inspections.'},{status:401,headers});
  if(!canReadBedInspections(await resolvedAccessProfileForUser(user)))return Response.json({error:'Housekeeping report access required.'},{status:403,headers});
  const query=new URL(request.url).searchParams,now=new Date();
  let dates:string[];
  try{
    if(query.size!==2)throw Error();
    dates=inspectionDays(query.get('from')||'',query.get('to')||'',now);
  }catch{return Response.json({error:'Choose one to seven operating days through today.'},{status:400,headers});}
  try{return Response.json({report:await readBedInspections(dates,now)},{headers});}
  catch{return Response.json({error:'Could not confirm the complete inspection history. Try again.'},{status:503,headers});}
}
