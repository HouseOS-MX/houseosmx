import {withHumanAttribution} from '@/server/human-attribution-context';
import {providerUnavailableResponse} from '@/server/provider-errors';
import {readScheduleAssignment} from '@/server/schedule-assignment-readback';
import {saveSchedule} from '@/server/schedule-save';
import {authorizeDataAccess} from '@/server/data-access';
import {readSharedDocumentFields} from '@/server/house-store';
import {scheduleReadPermissions,toolsActorScope} from '@/server/scoped-tools-access';
import {scheduleWeekDates,weekStartForDate} from '@/domain/schedule-roster';
import type {ToolsState} from '@/domain/tools';
import {saveActivityTimeCorrection} from '@/server/schedule-activity-time';
import {developmentScheduleAmendments} from '@/server/schedule-development-amendments';
export const runtime='nodejs';
/** Minimal dated Calendar context for the Schedule module; no Event plans, leads or results. */
export async function GET(request:Request){try{
 const access=await authorizeDataAccess(scheduleReadPermissions);if('response' in access)return access.response;
 const query=new URL(request.url).searchParams;if(query.has('assignment')){if([...query.keys()].some(key=>!['assignment','templateWeek'].includes(key))||query.getAll('assignment').length!==1||query.getAll('templateWeek').length>1)return Response.json({error:'Choose one assignment.'},{status:400});return readScheduleAssignment(query.get('assignment')??'',access,query.has('templateWeek')?query.get('templateWeek')??'':undefined);}
 const week=new URL(request.url).searchParams.get('week')??'';if(weekStartForDate(week)!==week||!scheduleWeekDates(week).length)return Response.json({error:'Choose a valid Schedule week.'},{status:400});
 // Capability failure disables the exception; canonical Schedule/auth failures still fail.
 const [doc,developmentAmendments]=await Promise.all([readSharedDocumentFields('tools',['people','calendarEvents']),developmentScheduleAmendments().catch(()=>false)]);if(!doc?.state)return Response.json({error:'Canonical Schedule context is unavailable.'},{status:503});const state=doc.state as ToolsState,scope=toolsActorScope(state,access.profile,access.user);
 const dates=new Set(scheduleWeekDates(week));
 const events=scope.propertySchedule||scope.departmentSchedule&&scope.departments.has('Activities')?state.calendarEvents.filter(e=>e.type==='ACTIVITY'&&dates.has(e.date)&&e.status!=='ARCHIVED'&&!e.briefArchive).map(({id,title,type,date,start,end,location,status,guestFacing})=>({id,title,type,date,start,end,location,status,guestFacing,owner:'Activities'})):[];
 return Response.json({events,revision:doc!.revision,developmentAmendments},{headers:{'cache-control':'no-store'}});
 }catch(error){return providerUnavailableResponse(error);}}
export const PATCH=withHumanAttribution(async(request:Request)=>{
 try{const text=await request.text();if(Buffer.byteLength(text)>250_000)return Response.json({ok:false,error:'Schedule command is too large. Save fewer changes at once; nothing was saved.'},{status:413});let input;try{input=JSON.parse(text)}catch{return Response.json({ok:false,error:'Invalid Schedule request.'},{status:400})}
 if(input?.mode==='ACTIVITY_TIME'&&Object.keys(input).length===2&&'correction' in input)return await saveActivityTimeCorrection(input.correction);
 return await saveSchedule(input);}catch(error){return providerUnavailableResponse(error);}
});
