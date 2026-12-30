import {cookies} from 'next/headers';
import {sessionUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {BAR_REPORT_PROPERTY} from '@/domain/bar-performance-access';
import {canReadOwnerEom} from '@/domain/owner-eom-access';
import {ownerMonthPattern} from '@/domain/owner-eom';
import {localDate} from '@/domain/house-scorecard';
import {readOwnerEom} from '@/server/owner-eom';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
const fail=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});

export async function GET(request:Request){
  try{
    const user=await sessionUser((await cookies()).get('houseos_session')?.value);
    if(!user?.active)return fail('Sign in to view this report.',401);
    const profile=await resolvedAccessProfileForUser(user);
    if(!profile||!canReadOwnerEom(user.role,profile)||
       (process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY||
       (process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()!=='MXN'){
      return fail('Owner reporting access required for Apapacho.',403);
    }
    const now=new Date(),params=new URL(request.url).searchParams,period=params.get('period');
    if(params.size!==(period===null?0:1)||period!==null&&
        (!ownerMonthPattern.test(period)||period>=localDate(now).slice(0,7))){
      return fail('Choose a completed month in Mexico City.',400);
    }
    return Response.json(await readOwnerEom({profile,role:user.role,userId:user.id},period,now),{headers});
  }catch{
    return fail('Could not verify the closed month. Refresh to try again.',503);
  }
}
