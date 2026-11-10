import {hasPermission} from '@/config/access/permissions';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {saveSharedDocument} from '@/server/house-store';
import {canonicalStaffPerson,photoVersion,standingLink,standingResponsibilities,type StandingResponsibilityLink} from '@/domain/staff-identity';
import {STAFF_PROPERTY_ID,StaffIdentityError,privatePhotoHeaders,recheckStaffAccess,requireStaffEditor,staffAccess,staffError,staffPerson,staffTools} from '@/server/staff-identity-access';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request){try{
 const access=await staffAccess(),url=new URL(request.url),manage=url.searchParams.get('manage')==='1',staffView=url.searchParams.get('surface')==='staff'&&hasPermission(access.profile,'STAFF_OVERVIEW_VIEW');
 if(manage)requireStaffEditor(access.profile,true);else if(!staffView&&!hasPermission(access.profile,'HOUSE_COVERAGE_VIEW'))throw new StaffIdentityError('Overview coverage viewing is required.',403);
 const doc=await staffTools(staffView),canManage=hasPermission(access.profile,'USER_EDIT')&&hasPermission(access.profile,'RESPONSIBLE_PERSON_SET');
 // New standing roles are opt-in so older clients retain their original projection.
 const responsibilities=standingResponsibilities.filter(row=>(row.key!=='night'||url.searchParams.get('night')==='1')&&(row.key!=='operations'||url.searchParams.get('operations')==='1')).map(definition=>{
  const link=standingLink(doc.state.standingResponsibilityLinks,STAFF_PROPERTY_ID,definition.key),person=link?.personId?canonicalStaffPerson(doc.state.people,link.personId):null;
  return {...definition,label:person?.name||link?.displayLabel||definition.legacyLabel,personId:person?.id||null,hasPhoto:Boolean(person&&photoVersion(person.photo)),unavailable:Boolean(link?.personId&&!person)};
 });
 return Response.json({revision:doc.revision,propertyId:STAFF_PROPERTY_ID,responsibilities,canManage,...(manage?{people:doc.state.people.filter(p=>canonicalStaffPerson(doc.state.people,p.id)).map(({id,name,primaryFunction})=>({id,name,primaryFunction}))}:{})},{headers:privatePhotoHeaders});
 }catch(error){return staffError(error);}}
async function post(request:Request){try{
 const access=await staffAccess();requireStaffEditor(access.profile,true);const body=await request.json();
 if(!body||Object.keys(body).some(key=>!['key','personId','expectedRevision','selectedName','confirmLabelChange'].includes(key)))throw new StaffIdentityError('Only an explicit Person selection and revision are accepted.');
 const definition=standingResponsibilities.find(row=>row.key===body.key);if(!definition)throw new StaffIdentityError('Unknown standing responsibility.');
 const doc=await staffTools();if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision!==doc.revision)throw new StaffIdentityError('Responsibilities or People changed. Refresh before confirming.',409);
 const prior=standingLink(doc.state.standingResponsibilityLinks,STAFF_PROPERTY_ID,definition.key),label=prior?.displayLabel||definition.legacyLabel;
 if(body.personId!==null&&typeof body.personId!=='string')throw new StaffIdentityError('Choose an existing canonical Person or clear the link.');
 const person=body.personId===null?null:staffPerson(doc.state,body.personId);
 if(person&&body.selectedName!==person.name)throw new StaffIdentityError('The selected Person name changed. Refresh and confirm the exact identity.',409);
 if(person&&person.name!==label&&body.confirmLabelChange!==true)throw new StaffIdentityError(`Confirm changing the displayed responsibility name from ${label} to the selected Person.`,422);
 await recheckStaffAccess(access,true);
 const link:StandingResponsibilityLink={propertyId:STAFF_PROPERTY_ID,key:definition.key,personId:person?.id||null,displayLabel:person?.name||label,actorUserId:access.user.id,at:new Date().toISOString(),revision:doc.revision+1,...(prior?{history:[...(prior.history||[]),{personId:prior.personId,displayLabel:prior.displayLabel,actorUserId:prior.actorUserId,at:prior.at,revision:prior.revision}]}:{})};
 const links=doc.state.standingResponsibilityLinks||[];
 if(links.filter(row=>row.propertyId===STAFF_PROPERTY_ID&&row.key===definition.key).length>1)throw new StaffIdentityError('Standing link is ambiguous; reconcile before changing it.',409);
 const saved=await saveSharedDocument('tools',{...doc.state,standingResponsibilityLinks:[...links.filter(row=>row.propertyId!==STAFF_PROPERTY_ID||row.key!==definition.key),link]},doc.revision,access.user.displayName);
 if(!saved.ok)throw new StaffIdentityError('Responsibilities changed on another device. Nothing was linked.',409);
 return Response.json({ok:true,revision:saved.document.revision,key:definition.key,personId:link.personId},{headers:privatePhotoHeaders});
 }catch(error){return staffError(error);}}
export const POST=withHumanAttribution(post);
