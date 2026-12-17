import type {ToolsState} from '@/domain/tools';
import {cookies} from 'next/headers';
import {sessionUser,readSharedDocumentFields,getSharedDocumentMetadata,readWorldBarEventRows} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {worldBarProperty} from '@/server/world-at-bar';
import {worldBarScope} from '@/domain/world-at-bar';
import {coverageClock} from '@/domain/house-coverage';
import {parrotLiveIdentity,parrotLiveScope} from '@/server/parrot-live-population';
import {assess,audience,canCheck,entryTimes,type Volume} from '@/domain/counter-watch';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store'};
const empty=(status=204)=>new Response(null,{status,headers});
export async function GET(){
 try{
  const user=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!user)return empty(401);
  const property=worldBarProperty(),profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,property))return empty(403);
  const team=hasPermission(profile,'BAR_GAME_VIEW')||hasPermission(profile,'BAR_VIEW');
  const lead=hasPermission(profile,'HOUSE_MANAGER_DAILY')||hasPermission(profile,'BAR_TEAM_MANAGE')||hasPermission(profile,'OPERATIONS_VIEW');
  if(!team&&!lead)return empty(403);
  const clock=coverageClock(),date=clock.date;
  const doc=await readSharedDocumentFields(parrotLiveScope(date),['date','coordinatedVersion','propertyId','sourceState','counterWatch']);
  const state=doc?.state as {counterWatch?:Volume;sourceState?:string}|undefined;
  const v=state?.counterWatch;
  if(!v||state?.sourceState!=='LIVE'||!parrotLiveIdentity(state,date)||!canCheck(v,Date.now())||coverageClock(new Date(v.through)).date!==date)return empty();
  const meta=await getSharedDocumentMetadata(worldBarScope(property));
  if(!meta?.revision)return empty();
  const from=v.through-(v.priorComplete?90:60)*60000,iso=new Date(from).toISOString();
  const [before,rows]=await Promise.all([
   readWorldBarEventRows(property,{throughRevision:meta.revision,occurredBefore:iso,revisionOrder:'desc',limit:1}),
   readWorldBarEventRows(property,{throughRevision:meta.revision,occurredFrom:iso,revisionOrder:'asc',limit:1000})
  ]);
  if(!before.length)return empty();
  const times=entryTimes(before[0],rows,meta.revision,from);
  const alert=times&&assess(v,times,Date.now());
  if(!alert)return empty();
  const roster=await readSharedDocumentFields('tools',['people','scheduleAssignments','schedulePublications','standingResponsibilityLinks']);
  if(!roster)return empty();
  const who=audience(roster.state as Partial<ToolsState>,property,user.id,clock);
  const escalated=alert.escalated&&who?.manager&&lead;
  if(!escalated&&!(who?.team&&team))return empty();
  const details=hasPermission(profile,'BAR_SALES_VIEW')?{paid:alert.paid,entries:alert.entries}:{};
  return Response.json({escalated:!!escalated,through:alert.through,...details},{headers});
 }catch{return empty(503);}
}
