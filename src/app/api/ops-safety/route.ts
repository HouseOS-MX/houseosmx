import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess,type Permission} from '@/config/access/permissions';
import {clockIdentity} from '@/domain/time-clock';
import {sessionUser} from '@/server/house-store';
import {getUserAccessAssignment} from '@/server/access-assignments';
import {accessWithAssignment,resolvedAccessProfileForUser} from '@/server/access-control';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {activeAlerts,logResponse,raiseAlert,respond,timeline} from '@/server/ops-safety';
import {listGuestCases} from '@/server/guest-case-service';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const json=(value:object,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store',vary:'Cookie'}});
const deny=(error='This action requires management access.',status=403)=>json({ok:false,error},status);

async function handle(request:Request){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return deny('Sign in to House OS.',401);
  if(clockIdentity(user.role))return deny('Staff access required.');
  const feed=request.method==='GET'&&!new URL(request.url).searchParams.has('caseId');
  // Empty polls need only the session and property boundary. Avoid loading the
  // Reception staff directory every six seconds when there is nothing to show.
  const alerts=feed?await activeAlerts():null;
  if(alerts&&alerts.length===0){
   const base=accessWithAssignment(user,await getUserAccessAssignment(user.id));
   if(!base||!hasPropertyAccess(base,property))return deny('Property access required.');
   return json({ok:true,alerts,canManage:false,canView:false,now:new Date().toISOString()});
  }
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,property))return deny('Property access required.');
  const any=(...permissions:Permission[])=>permissions.some(p=>hasPermission(profile,p));
  const canView=any('GUEST_CASE_VIEW');
  const canRaise=any('GUEST_CASE_CREATE','GUEST_ISSUE_LOG','GUEST_REQUEST_LOG','GUEST_CONDUCT_REPORT');
  const canLog=canView&&(canRaise||any('GUEST_CASE_EDIT','GUEST_CONDUCT_EVIDENCE_ADD'));
  const canManage=['Owner','General Manager','Operations Manager'].includes(user.role)&&any('GUEST_CONDUCT_REMOVAL_OUTCOME');
  const visible=<T extends {caseId?:string}>(alert:T)=>canView?alert:{...alert,caseId:undefined};
  const get=request.method==='GET';
  const body=get?null:await request.json().catch(()=>null);
  if(!get&&(!body||typeof body!=='object'||Array.isArray(body)||!request.headers.get('content-type')?.includes('application/json')))
   return deny('Check the response details.',400);
  const caseId=get?new URL(request.url).searchParams.get('caseId'):body.caseId;
  if((get&&caseId!==null)||body?.action==='log'){
   if(!canView||(!get&&!canLog))return deny('Guest Care access required.');
   if(!caseId||typeof caseId!=='string'||(await listGuestCases()).filter(c=>c.id===caseId).length!==1)
    return deny('The guest case could not be identified.',404);
   return json({ok:true,events:get?await timeline(caseId):await logResponse(user,caseId,body),canLog});
  }
  if(alerts)return json({ok:true,alerts:alerts.map(visible),canManage,canView,now:new Date().toISOString()});
  if(body.action==='raise'){
   if(!canRaise)return deny('Guest issue reporting access required.');
   return json({ok:true,alert:visible(await raiseAlert(user,body))});
  }
  if(body.action!=='ack'&&body.action!=='resolve')return deny('Unknown safety action.',400);
  if(!canManage)return deny();
  return json({ok:true,alert:visible(await respond(user,body.id,body.action,body.note))});
 }catch(error){
  if(request.method!=='GET'&&error instanceof Error&&/^(Another manager|The alert is no longer|A manager must|This submission|Enter a valid incident time|Check the length|The safety response changed)/.test(error.message))
   return deny(error.message,409);
  return deny('House OS could not confirm the response. Contact management directly and retry.',503);
 }
}
export const GET=handle;
export const POST=withHumanAttribution(handle);
