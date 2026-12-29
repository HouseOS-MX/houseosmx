import {cookies} from 'next/headers';
import {sessionUser,getSharedDocumentRaw} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {staffOverviewAccess,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
import {canReadHouseScorecard} from '@/domain/house-scorecard-access';
import {operatingDateFor} from '@/domain/operating-day';
import {grace,scoreScope,readScoreRecord} from '@/server/house-score-record';
import type {HouseDayScore} from '@/domain/house-day-score';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
const fail=(status:number)=>Response.json({ok:false},{status,headers});

// The ring is shared. Only disclose reasons within the reader's existing scope.
// Never return the raw snapshot, private sales, guest details or source receipts.
function project(score:HouseDayScore,profile:AccessProfile){
  const access=staffOverviewAccess(profile);
  const management=!profile.frontDeskOnly&&canReadHouseScorecard(profile);
  const teamRepairs=!profile.frontDeskOnly&&(hasPermission(profile,'MAINTENANCE_ASSIGN')||
    hasPermission(profile,'MAINTENANCE_HISTORY_VIEW')||hasPermission(profile,'MAINTENANCE_VERIFY')||
    hasPermission(profile,'TOOLS')&&hasPermission(profile,'MAINTENANCE_VIEW'));
  const items:HouseDayScore['items']=[];
  let hidden=0;
  for(const item of score.items){
    const allowed=item.area==='Rooms'||item.area==='Bar'?management:
      item.area==='Activities'?hasPermission(profile,'EVENTS_VIEW'):
      item.key==='birthday'?access.birthdays:item.key==='dob'?hasPermission(profile,'GUEST_VIEW'):
      item.key==='followUp'?hasPermission(profile,'GUEST_CASE_VIEW'):
      item.key==='inspections'?access.turnover:hasPermission(profile,'HOUSE_MANAGER_DAILY');
    if(allowed)items.push(item.key==='maintenance'&&item.lost>0&&teamRepairs?{...item,canViewRepairs:true}:item);
    else hidden+=item.lost;
  }
  if(hidden>0)items.push({area:'Operations',key:'restricted',label:'Other House checks',detail:'Breakdown restricted to authorized roles',state:'PARTIAL',lost:hidden,credit:0});
  return {...score,items};
}

export async function GET(){
  try{
    const user=await sessionUser((await cookies()).get('houseos_session')?.value);
    if(!user)return fail(401);
    const profile=await resolvedAccessProfileForUser(user);
    if(!profile||!staffOverviewAccess(profile).condition||
      (process.env.CLOUDBEDS_PROPERTY_ID||STAFF_OVERVIEW_PROPERTY)!==STAFF_OVERVIEW_PROPERTY)return fail(403);
    const date=operatingDateFor();
    const row=readScoreRecord(await getSharedDocumentRaw(scoreScope(date)),date);
    if(!row||row.score.status!=='LIVE'||date!==operatingDateFor())return fail(503);
    const age=Date.now()-Date.parse(row.score.asOf);
    if(age<0||age>grace)return fail(503);
    return Response.json({ok:true,score:project(row.score,profile)},{headers});
  }catch{return fail(503);}
}
