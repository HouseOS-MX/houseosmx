import {randomUUID} from 'node:crypto';
import {authorizeDataAccess} from '@/server/data-access';
import {hasPermission} from '@/config/access/permissions';
import {currentHumanAttribution,withHumanAttribution} from '@/server/human-attribution-context';
import {readScheduleActivityDocument,commitCalendarTitle} from '@/server/house-store';
import {CALENDAR_OWNER_PROPERTY as propertyId} from '@/server/calendar-owner-correction';
import {listOperationalEvents,type OperationalEvent} from '@/server/binding-store';
import {mexicoCityClock} from '@/domain/activity-recurrence';
import {prepareCalendarTitle} from '@/domain/calendar-title';
import type {ToolsState} from '@/domain/tools';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const conflict=()=>reply({ok:false,error:'The selection changed or has a conflicting assignment. Reload House Calendar and review the dates.'},409);
async function patch(request:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const access=await authorizeDataAccess(['EVENT_EDIT']);
    if('response' in access)return access.response;
    const actor=await currentHumanAttribution();
    const input=await request.json().catch(()=>null);
    if(!actor||actor.actorUserId!==access.user.id||(process.env.CLOUDBEDS_PROPERTY_ID||propertyId)!==propertyId||
      !hasPermission(access.profile,'TOOLS_CALENDAR')||!hasPermission(access.profile,'EVENT_EDIT')||
      (input?.scope==='SERIES'&&!hasPermission(access.profile,'EVENT_PUBLISH')))
      return reply({ok:false,error:'You do not have permission to rename this item.'},403);
    if(!input||!['DRAFT','SERIES'].includes(input.scope)||typeof input.title!=='string'||
      !input.title.trim()||input.title.length>160||/[\x00-\x1f\x7f]/.test(input.title)||
      typeof input.expectedTitle!=='string'||!Number.isSafeInteger(input.expectedRevision)||
      !Number.isSafeInteger(input.count)||input.count<1||
      (input.scope==='SERIES'?typeof input.seriesId!=='string':input.seriesId!==undefined)||
      Object.keys(input).some(k=>!['scope','seriesId','title','expectedTitle','expectedRevision','count'].includes(k)))
      return reply({ok:false,error:'Enter a single title of up to 160 characters.'},400);
    const {id}=await params;
    const doc=await readScheduleActivityDocument();
    if(!doc||doc.revision!==input.expectedRevision)return conflict();
    const clock=mexicoCityClock(),title=input.title.trim();
    const change=prepareCalendarTitle(doc.state as ToolsState,id,clock,{...input,title});
    if(!change)return conflict();
    const {group,next}=change;
    const audit:OperationalEvent={id:randomUUID(),occurredAt:clock.iso,propertyId,eventType:'CALENDAR_TITLE_CORRECTED',
      source:'HOUSE_OS',sourceRef:'calendar-title:'+id,entityType:group.series?'ACTIVITY':'EVENT',entityId:id,
      actor:actor.actorName,payload:{...actor,scope:group.scope,seriesId:group.series?.id,priorSeriesTitle:group.series?.title,
        affected:group.events.map(({id,date,title})=>({id,date,title})),newTitle:title,beforeRevision:doc.revision,afterRevision:doc.revision+1}};
    const result=await commitCalendarTitle(next,doc.revision,audit);
    if(!result.ok)return conflict();
    const history=await listOperationalEvents({entityId:id,entityType:audit.entityType,limit:5});
    if(!history.some(row=>row.id===audit.id))throw Error('Missing receipt');
    return reply({ok:true,title,revision:doc.revision+1,count:group.events.length});
  }catch{
    return reply({ok:false,error:'Save could not be confirmed. Reload House Calendar before trying again.'},503);
  }
}
export const PATCH=withHumanAttribution(patch);
