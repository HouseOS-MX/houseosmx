import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {canReadOverviewOccupancy} from '@/domain/overview-occupancy';
import {STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {readOverviewOccupancy} from '@/server/overview-occupancy';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};

export async function GET(){
 const user=await sessionUser((await cookies()).get('houseos_session')?.value);
 if(!user)return Response.json({error:'Unauthorized'},{status:401,headers});
 if((process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY)!==STAFF_OVERVIEW_PROPERTY||!canReadOverviewOccupancy(await resolvedAccessProfileForUser(user)))
  return Response.json({error:'Management access required.'},{status:403,headers});
 try{
  const snapshot=await readOverviewOccupancy();
  if(snapshot)return Response.json(snapshot,{headers});
 }catch{
  return Response.json({error:'Could not read saved occupancy.'},{status:503,headers});
 }
 return Response.json({error:'No confirmed occupancy available.'},{status:503,headers});
}
