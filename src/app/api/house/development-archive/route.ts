import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {getDevelopmentArchivePage,sessionUser} from '@/server/house-store';
import {providerUnavailableResponse} from '@/server/provider-errors';

export const runtime='nodejs';
export async function GET(request:Request){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return Response.json({error:'Unauthorized'},{status:401});
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPermission(profile,'SYSTEM_MEMORY')||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'))return Response.json({error:'SYSTEM_MEMORY and property access required.'},{status:403});
  const q=new URL(request.url).searchParams;
  const number=(key:string,fallback:number)=>q.has(key)&&!/^\d+$/.test(q.get(key)!)?NaN:Number(q.get(key)??fallback);
  const entry=number('entry',0),offset=number('offset',0),limit=number('limit',25);
  if(![entry,offset,limit].every(Number.isSafeInteger)||entry<0||offset<0||entry>2147483647||offset>2147483647||limit<1||limit>25)return Response.json({error:'Use a nonnegative entry/offset and a limit of 1–25.'},{status:400});
  return Response.json(await getDevelopmentArchivePage(entry,offset,limit),{headers:{'cache-control':'no-store'}});
 }catch(error){return providerUnavailableResponse(error);}
}
