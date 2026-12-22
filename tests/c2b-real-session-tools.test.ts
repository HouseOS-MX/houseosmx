import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {positions,type Position,type Permission} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
import {createUser,authenticateUser,createSession,sessionUser,getSharedDocument,saveSharedDocument,type StoredUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {GET,PUT} from '@/app/api/shared/[scope]/route';
import {PATCH as execute} from '@/app/api/events/[id]/execution/route';
import {PATCH as debrief} from '@/app/api/events/[id]/command/route';
import type {ToolsState,ToolFunction} from '@/domain/tools';

const property='8335835769864192',users=new Map<Position,StoredUser>();
const context={params:Promise.resolve({scope:'tools'})};
const request=new Request('http://localhost/api/shared/tools');
let fixture:ToolsState;
const personId=(role:Position)=>`person-${role}`;
const fn=(role:Position):ToolFunction=>role.includes('Front Desk')||role==='Reception'?'Front Desk':role.includes('Cleaning')?'Cleaning':role.includes('Bar')?'Bar':role==='Maintenance'?'Maintenance':role==='Night Staff'?'Night':'Management';
async function login(role:Position){const user=users.get(role)!,verified=await authenticateUser(user.userCode,'4826');expect(verified?.id).toBe(user.id);session.token=(await createSession(user.id,verified!)).token;expect((await sessionUser(session.token))?.id).toBe(user.id);return user;}
async function read(){const response=await GET(request,context);expect(response.status).toBe(200);return response.json();}
async function write(state:unknown){const document=await getSharedDocument('tools');return PUT(new Request(request,{method:'PUT',body:JSON.stringify({state,expectedRevision:document!.revision})}),context);}
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',process.env.C2B_BROWSER_DB_PATH||join(mkdtempSync(join(tmpdir(),'houseos-c2b-')),'synthetic.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 for(const [index,role] of positions.entries()){const user=await createUser(`Synthetic ${role}`,role,'4826',String(index+1).padStart(2,'0'));users.set(role,user);await setUserAccessAssignment(user.id,{permissions:'ROLE_DEFAULT',properties:[property]},'Synthetic setup');}
 const event={id:'event-bar',title:'Synthetic Bar event',type:'EVENT' as const,date:'2026-10-09',start:'19:00',end:'22:00',location:'Bar',owner:'Display owner',status:'PUBLISHED' as const,guestFacing:true,eventLeadPersonId:personId('Bar')};
 const plan={id:'plan-bar',eventId:event.id,status:'PUBLISHED' as const,intention:'Canonical event',guestPromise:'',propertyExpression:'',experienceStandards:[],antiStandards:[],decisionRules:[],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',performance:{},departmentWork:[{id:'bar-action',department:'Bar' as const,task:'Prepare service',owner:'Display owner',status:'OPEN' as const}]};
 const ticket={id:'maintenance-own',title:'Synthetic repair',area:'Room 1',problemClass:'Lock',severity:'NORMAL' as const,owner:'Maintenance',status:'ASSIGNED' as const,reportedAt:'2026-10-09T08:00:00Z',due:'Today',detail:'Required context',evidence:[],assignedPersonId:personId('Maintenance'),assignedPersonName:'Synthetic Maintenance',requiredOutcome:'Lock works',assignmentDue:'2026-10-09T20:00:00Z'};
 fixture={scheduleStatus:'DRAFT',scheduleAssignments:positions.map(role=>({id:`shift-${role}`,date:'2026-10-09',function:fn(role),position:'Shift',person:'Same display name',personId:personId(role),start:'08:00',end:'12:00',location:'Apapacho',status:'DRAFT' as const})),schedulePublications:{},people:positions.map(role=>({id:personId(role),authUserId:users.get(role)!.id,userCode:users.get(role)!.userCode,name:'Same display name',primaryFunction:fn(role),functions:[fn(role)],phone:'private-phone',email:'private-email',notes:'private-notes',active:true})),calendarEvents:[event],eventPlans:[plan],trainingPrograms:[{id:'assigned-program',title:'Assigned program',audience:'All',status:'PUBLISHED',owner:'Training',modules:[{id:'assigned-module',title:'Assigned module',outcome:'Safe work',content:['Canonical lesson'],evidence:'Observation',assessment:'Manager review',source:'Canonical program'},{id:'unassigned-module',title:'Unassigned secret module',outcome:'Private work',content:['Private lesson'],evidence:'Observation',assessment:'Review',source:'Other'}]},{id:'other-program',title:'Unassigned program',audience:'Volunteer',status:'PUBLISHED',owner:'Training',modules:[]}],trainingProgress:positions.map(role=>({id:`progress-${role}`,personId:personId(role),programId:'assigned-program',moduleId:'assigned-module',status:'NOT_STARTED' as const})),maintenanceTickets:[ticket,{...ticket,id:'maintenance-other',assignedPersonId:personId('Bar')}],standards:[],checklists:[],marketingItems:[{id:'private-marketing'} as any],messageTemplates:[{id:'private-message'} as any],exportHistory:[{id:'private-export'} as any],retiredUserCodes:['90']};
});
beforeEach(async()=>{session.token='';for(const role of positions)await setUserAccessAssignment(users.get(role)!.id,{permissions:'ROLE_DEFAULT',properties:[property]},'Synthetic setup');const document=await getSharedDocument('tools');await saveSharedDocument('tools',structuredClone(fixture),document?.revision||0,'Synthetic setup');});
afterAll(()=>vi.unstubAllEnvs());

describe.each(positions)('C2B authenticated ROLE DEFAULT: %s',role=>{
 it('aligns own Schedule route and canonical data without widening staff grants',async()=>{const user=await login(role),profile=(await resolvedAccessProfileForUser(user))!;expect(canAccessProductionPath(profile,'/tools/schedule')).toBe(role!=='Reception');const {state}=await read();if(role==='Reception'){expect(state).not.toHaveProperty('scheduleAssignments');expect(state).not.toHaveProperty('trainingPrograms');expect(JSON.stringify(state.people)).not.toContain('private-');return;}const propertyRoles=['Owner','General Manager','Operations Manager'];const departmentRoles=['Front Desk Lead','Bar Manager'];const expected=propertyRoles.includes(role)?fixture.scheduleAssignments:departmentRoles.includes(role)?fixture.scheduleAssignments.filter(row=>row.function===fn(role)):fixture.scheduleAssignments.filter(row=>row.personId===personId(role));expect(state.scheduleAssignments.map((row:any)=>row.id)).toEqual(expected.map(row=>row.id));if(!propertyRoles.includes(role)){for(const key of ['messageTemplates','marketingItems','exportHistory','retiredUserCodes','recyclableUserCodes','pendingUserCodeReleases'])expect(state).not.toHaveProperty(key);expect(JSON.stringify(state.people)).not.toContain('private-');}expect(canAccessProductionPath(profile,'/tools/events')).toBe(['Owner','General Manager','Operations Manager','Bar Manager'].includes(role));});
 it('wrong property is denied before projected state or writes',async()=>{const user=await login(role);await setUserAccessAssignment(user.id,{permissions:'ROLE_DEFAULT',properties:['OTHER']},'Synthetic setup');expect((await GET(request,context)).status).toBe(403);expect((await write({scheduleAssignments:[]})).status).toBe(403);});
 it('FULL retains full Tools reads except for Front Desk Reception',async()=>{const user=await login(role);await setUserAccessAssignment(user.id,{permissions:'ALL',properties:[property]},'Synthetic setup');const {state}=await read();if(role==='Reception'){expect(state.people.map((row:any)=>row.id)).toEqual([personId(role)]);for(const key of ['marketingItems','trainingPrograms','scheduleAssignments'])expect(state).not.toHaveProperty(key);return;}expect(state.people).toHaveLength(12);expect(state.marketingItems[0].id).toBe('private-marketing');});
});
it.each(['Reception','Cleaning','Bar','Night Staff','Maintenance','Volunteer'] as const)('%s own Schedule is read only and rejects forged/reassigned shifts',async role=>{await login(role);const before=await getSharedDocument('tools');expect((await write({scheduleAssignments:[{...fixture.scheduleAssignments[0],personId:personId(role)}]})).status).toBe(403);expect((await write({scheduleAssignments:[]})).status).toBe(403);expect((await getSharedDocument('tools'))!.revision).toBe(before!.revision);});
it('Volunteer sees only assigned modules; completion persists, is visible to supervisor, and cannot certify/complete someone else',async()=>{
 await login('Volunteer');const initial=(await read()).state;expect(initial.trainingPrograms.map((row:any)=>row.id)).toEqual(['assigned-program']);expect(initial.trainingPrograms[0].modules.map((row:any)=>row.id)).toEqual(['assigned-module']);expect(initial.trainingProgress).toHaveLength(1);for(const key of ['maintenanceTickets','standards','eventPlans','calendarEvents','marketingItems'])expect(initial).not.toHaveProperty(key);
 const row=initial.trainingProgress[0];expect((await write({trainingProgress:[{...row,status:'COMPLETED'}]})).status).toBe(200);await login('Volunteer');expect((await read()).state.trainingProgress[0].status).toBe('COMPLETED');expect((await write({trainingProgress:[{...row,status:'CERTIFIED',verifiedBy:'Fake manager'}]})).status).toBe(403);expect((await write({trainingProgress:[{...fixture.trainingProgress[0],status:'COMPLETED'}]})).status).toBe(403);expect((await write({trainingProgress:[{...row,id:'forged',moduleId:'unassigned-module',status:'COMPLETED'}]})).status).toBe(403);await login('Owner');expect((await read()).state.trainingProgress.find((row:any)=>row.personId===personId('Volunteer')).status).toBe('COMPLETED');
});
// A Night operator with a Reception login still has custom Training rights.
async function loginNightReception(){
 const document=(await getSharedDocument('tools'))!;
 const state=document.state as ToolsState;
 const people=state.people.map(row=>row.id===personId('Reception')?{...row,primaryFunction:'Night' as const,functions:['Night' as const]}:row);
 expect((await saveSharedDocument('tools',{...state,people},document.revision,'Synthetic Night setup')).ok).toBe(true);
 return login('Reception');
}
it('Front Desk cannot reopen Training through a custom assignment',async()=>{
 const user=await login('Reception');
 await setUserAccessAssignment(user.id,{permissions:['TRAINING_ASSIGNED_VIEW','TRAINING_COMPLETE'],properties:[property]},'Synthetic setup');
 expect((await GET(request,context)).status).toBe(403);
 expect((await write({trainingProgress:[]})).status).toBe(403);
});
it('CUSTOM staff training works independently of their role and cannot return full Tools',async()=>{const user=await loginNightReception();await setUserAccessAssignment(user.id,{permissions:['TRAINING_ASSIGNED_VIEW','TRAINING_COMPLETE'],properties:[property]},'Synthetic setup');const {state}=await read();expect(state.trainingProgress).toHaveLength(1);expect(state).not.toHaveProperty('scheduleAssignments');expect(state.people).toHaveLength(1);expect((await write({trainingProgress:[{...state.trainingProgress[0],status:'COMPLETED'}]})).status).toBe(200);expect((await write({trainingPrograms:[]})).status).toBe(403);});
it('Maintenance sees own work, accepts/adds evidence/completes it; independent manager sees/verifies persisted truth',async()=>{
 await login('Maintenance');let state=(await read()).state;expect(state.maintenanceTickets.map((row:any)=>row.id)).toEqual(['maintenance-own']);for(const key of ['trainingPrograms','eventPlans','standards'])expect(state).not.toHaveProperty(key);let row=state.maintenanceTickets[0];expect((await write({maintenanceTickets:[{...row,status:'DIAGNOSING'}]})).status).toBe(200);row=(await read()).state.maintenanceTickets[0];expect((await write({maintenanceTickets:[{...row,evidence:['Lock tested']}]})).status).toBe(200);row=(await read()).state.maintenanceTickets[0];expect((await write({maintenanceTickets:[{...row,status:'SUBMITTED'}]})).status).toBe(200);await login('Maintenance');row=(await read()).state.maintenanceTickets[0];expect(row.status).toBe('SUBMITTED');expect(row.humanAttribution.updated.actorUserId).toBe(users.get('Maintenance')!.id);expect((await write({maintenanceTickets:[{...row,status:'VERIFIED',verification:'Self verified'}]})).status).toBe(403);expect((await write({maintenanceTickets:[{...fixture.maintenanceTickets[1],status:'SUBMITTED'}]})).status).toBe(403);
 await login('General Manager');state=(await read()).state;const tickets=state.maintenanceTickets.map((ticket:any)=>ticket.id===row.id?{...ticket,status:'VERIFIED',verification:'Independent lock test'}:ticket);expect((await write({...state,maintenanceTickets:tickets})).status).toBe(200);await login('Maintenance');expect((await read()).state.maintenanceTickets[0].status).toBe('VERIFIED');expect(((await getSharedDocument('tools'))!.state as ToolsState).maintenanceTickets.length).toBe(2);
});
it('assigned Bar Event Lead can execute one canonical action without builder, Results or debrief changes',async()=>{
 await login('Bar');const profile=(await resolvedAccessProfileForUser(users.get('Bar')!))!;expect(canAccessProductionPath(profile,'/tools/events')).toBe(false);const before=(await getSharedDocument('tools'))!.state as ToolsState,action=before.eventPlans[0].departmentWork![0];const call=(patch:unknown,expectedAction=action)=>execute(new Request('http://localhost/api/events/event-bar/execution',{method:'PATCH',body:JSON.stringify({actionId:action.id,expectedAction,patch})}),{params:Promise.resolve({id:'event-bar'})});expect((await call({status:'DONE',observation:'Service prepared'})).status).toBe(200);const after=(await getSharedDocument('tools'))!.state as ToolsState;expect(after.eventPlans[0].departmentWork![0].status).toBe('DONE');expect(after.eventPlans[0].performance).toEqual(before.eventPlans[0].performance);expect(after.eventPlans[0].debrief).toEqual(before.eventPlans[0].debrief);expect(after.people).toEqual(before.people);await login('Bar');expect((await read()).state.eventPlans[0].departmentWork[0].status).toBe('DONE');expect((await call({owner:'Someone else'})).status).toBe(400);expect((await call({status:'OPEN'})).status).toBe(409);
 await login('Bar Manager');expect((await call({status:'OPEN'},after.eventPlans[0].departmentWork![0])).status).toBe(403);
});
it('assigned lead debrief retains its original canonical path',async()=>{await login('Bar');const plan=((await getSharedDocument('tools'))!.state as ToolsState).eventPlans[0];const response=await debrief(new Request('http://localhost/api/events/event-bar/command',{method:'PATCH',body:JSON.stringify({expectedPlan:plan,debrief:{worked:'Good service',improve:'Timing',surprised:'Participation',nextChange:'Earlier preparation',improvementOwner:'',standardRevision:''}})}),{params:Promise.resolve({id:'event-bar'})});expect(response.status).toBe(200);expect(((await getSharedDocument('tools'))!.state as ToolsState).eventPlans[0].debrief?.worked).toBe('Good service');});
it('unauthenticated Tools and execution requests are denied',async()=>{expect((await GET(request,context)).status).toBe(401);expect((await execute(new Request('http://localhost/api/events/event-bar/execution',{method:'PATCH',body:'{}'}),{params:Promise.resolve({id:'event-bar'})})).status).toBe(401);});
it('CUSTOM assignment and certification permissions stay distinct from completing other people\'s training',async()=>{
 const user=await loginNightReception();await setUserAccessAssignment(user.id,{permissions:['TRAINING_ASSIGN','TRAINING_COMPLETE'],properties:[property]},'Synthetic setup');let state=(await read()).state;
 const other=state.trainingProgress.find((row:any)=>row.personId===personId('Volunteer'));
 expect((await write({trainingProgress:state.trainingProgress.map((row:any)=>row.id===other.id?{...row,status:'COMPLETED'}:row)})).status).toBe(403);
 const assigned={...other,id:'new-assignment',moduleId:'unassigned-module',status:'NOT_STARTED'};
 expect((await write({trainingProgress:[...state.trainingProgress,{...assigned,personId:'foreign-person'}]})).status).toBe(403);
 expect((await write({trainingProgress:[...state.trainingProgress,assigned]})).status).toBe(200);
 await login('Volunteer');expect((await read()).state.trainingPrograms[0].modules.map((row:any)=>row.id)).toContain('unassigned-module');
 await login('Reception');await setUserAccessAssignment(user.id,{permissions:['TRAINING_CERTIFY'],properties:[property]},'Synthetic setup');state=(await read()).state;
 expect((await write({trainingProgress:state.trainingProgress.map((row:any)=>row.id===assigned.id?{...row,status:'CERTIFIED',verifiedBy:'Forged name'}:row)})).status).toBe(200);
 await login('Volunteer');expect((await read()).state.trainingProgress.find((row:any)=>row.id===assigned.id)).toMatchObject({status:'CERTIFIED',verifiedBy:user.displayName});
});
it('Event author creates and edits canonical Event drafts while execution-only users and other Calendar object types remain denied',async()=>{
 await login('Bar Manager');let state=(await read()).state;const draft={...fixture.calendarEvents[0],id:'author-draft',status:'DRAFT',eventLeadPersonId:undefined};expect((await write({calendarEvents:[...state.calendarEvents,draft]})).status).toBe(200);
 await login('Bar Manager');state=(await read()).state;expect((await write({calendarEvents:state.calendarEvents.map((row:any)=>row.id===draft.id?{...row,title:'Edited canonical draft'}:row)})).status).toBe(200);
 expect((await write({calendarEvents:[...state.calendarEvents,{...draft,id:'foreign-calendar',type:'SPECIAL_DATE'}]})).status).toBe(403);
 await login('Bar');state=(await read()).state;expect((await write({calendarEvents:state.calendarEvents.map((row:any)=>row.id===draft.id?{...row,title:'Unauthorized'}:row)})).status).toBe(403);
 await login('Owner');expect((await read()).state.calendarEvents.find((row:any)=>row.id===draft.id).title).toBe('Edited canonical draft');
});
it('CUSTOM Training creation preserves existing edit authority and cannot edit a stored program without TRAINING_EDIT',async()=>{
 const user=await loginNightReception();await setUserAccessAssignment(user.id,{permissions:['TRAINING_CREATE'],properties:[property]},'Synthetic setup');const state=(await read()).state,program={...fixture.trainingPrograms[0],id:'new-training-program'};
 expect((await write({trainingPrograms:[...state.trainingPrograms,program]})).status).toBe(200);
 expect((await write({trainingPrograms:state.trainingPrograms.map((row:any)=>row.id===fixture.trainingPrograms[0].id?{...row,title:'Unauthorized edit'}:row)})).status).toBe(403);
 await login('Owner');expect((await read()).state.trainingPrograms.find((row:any)=>row.id===program.id).title).toBe(program.title);
});
it('CUSTOM Maintenance intake reveals its own persisted request without assigning work or exposing other tickets',async()=>{
 const user=await login('Cleaning');await setUserAccessAssignment(user.id,{permissions:['MAINTENANCE_CREATE'],properties:[property]},'Synthetic setup');expect((await read()).state.maintenanceTickets).toEqual([]);
 const {assignedPersonId,assignedPersonName,requiredOutcome,assignmentDue,...context}=fixture.maintenanceTickets[0];const ticket={...context,id:'intake',status:'OPEN'};
 expect((await write({maintenanceTickets:[{...ticket,assignedPersonId:personId('Maintenance')}]})).status).toBe(403);
 expect((await write({maintenanceTickets:[ticket]})).status).toBe(200);await login('Cleaning');expect((await read()).state.maintenanceTickets.map((row:any)=>row.id)).toEqual(['intake']);
 await login('Owner');expect((await read()).state.maintenanceTickets).toHaveLength(3);
});
