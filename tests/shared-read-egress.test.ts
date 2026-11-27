import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {masterAccessProfile,type AccessProfile,type Permission} from '@/config/access/permissions';
import {houseReadFields,projectHouseState} from '@/server/shared-state-policy';
import {scopedToolsReadFields,projectToolsState} from '@/server/scoped-tools-access';
import {readCurrentHouseFields,currentDemandHouseFields,currentDemandToolsFields} from '@/server/operational-read-projections';
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {getSharedDocumentRaw,readSharedDocumentFields} from '@/server/house-store';
import {listCanonicalPeople,canonicalPersonForUser} from '@/server/person-model';

const profile=(permissions:Permission[]):AccessProfile=>({...masterAccessProfile,permissions});
const actor={id:'auth',userCode:'21'};
const person={id:'person',name:'Synthetic',active:true,authUserId:'auth',userCode:'21',primaryFunction:'Cleaning',functions:['Cleaning'],phone:''};
const tools:Record<string,unknown>={people:[person],scheduleAssignments:[{id:'shift',personId:'person',date:'2026-11-27',function:'Cleaning',status:'PUBLISHED'}],trainingProgress:[{id:'progress',personId:'person',programId:'program',moduleId:'module'}],trainingPrograms:[{id:'program',modules:[{id:'module'}]}],scheduleStatus:'PUBLISHED',schedulePublications:{},scheduleTemplateWeeks:[],scheduleResponsibilityDefinitions:[],maintenanceTickets:[],calendarEvents:[],eventPlans:[{id:'large-plan',privateResults:'x'.repeat(4_865_094)}],standards:[],checklists:[]};
const house:Record<string,unknown>={operatingDate:'2026-11-27',rooms:{},roomControls:{},guestCases:[],tasks:[],exceptions:[],eventItems:[],eventControls:{},eventPreflight:{},handovers:[],standardAudits:[],auditTrail:[{id:'large-audit',detail:'x'.repeat(9_538_704)}],developmentTaskArchive:[{tasks:'x'.repeat(32_735_503)}],payments:[],publishedRoster:null};
let calls:URL[],bytes:number,failProjection:boolean;
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-27T17:00:00Z'));calls=[];bytes=0;failProjection=false;
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 vi.stubGlobal('fetch',vi.fn(async(input:string)=>{
  const url=new URL(input);calls.push(url);let payload:unknown;
  if(url.pathname.endsWith('/houseos_users'))payload=[{id:'auth',user_code:'21',display_name:'Synthetic',role:'Cleaning',active:true,created_at:'2026-01-01T00:00:00Z'}];
  else if(url.pathname.endsWith('/houseos_get_operational_house')){const {developmentTaskArchive:_,...state}=house;payload={scope:'house',revision:9,state,updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'};}
  else if(url.pathname.endsWith('/houseos_shared_documents')){
   const scope=url.searchParams.get('scope')?.slice(3)||'tools',state=scope==='house'?house:tools,select=url.searchParams.get('select')!;
   if(failProjection&&select!=='*')return Response.json({message:'projection unavailable'},{status:400});
   const row:Record<string,unknown>={scope,revision:9,updated_at:'2026-11-27T16:00:00Z',updated_by:'Synthetic'};
   if(select==='*')row.state_json=state;
   for(const item of select.split(',')){const match=item.match(/^(field\d+):state_json->(.+)$/);if(match)row[match[1]]=state[match[2]]??null;}
   payload=[row];
  }else throw Error('Unexpected transport '+url.pathname);
  const body=JSON.stringify(payload);bytes+=Buffer.byteLength(body);return new Response(body,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});

describe('actual managed shared-document transport boundaries',()=>{
 it('identity retains binding, Schedule and training IDs without event plans or full Tools reads',async()=>{
  const full=await getSharedDocumentRaw('tools'),before=bytes;calls=[];bytes=0;
  const found=await canonicalPersonForUser('auth');
  expect(found).toMatchObject({id:'person',scheduleAssignmentIds:['shift'],trainingProgressIds:['progress'],auth:{userId:'auth'}});
  expect(calls.filter(u=>u.pathname.endsWith('houseos_shared_documents')).map(u=>u.searchParams.get('select'))).toEqual(['scope,revision,updated_at,updated_by,field0:state_json->people,field1:state_json->scheduleAssignments,field2:state_json->trainingProgress']);
  expect(bytes).toBeLessThan(before/100);expect((full?.state as Record<string,unknown>).eventPlans).toEqual(tools.eventPlans);
  expect((await listCanonicalPeople())[0].displayName).toBe('Synthetic');
 });
 it.each([['SCHEDULE_OWN_VIEW'],['SCHEDULE_DEPARTMENT_VIEW'],['MAINTENANCE_VIEW'],['TRAINING_ASSIGNED_VIEW'],['EVENT_PERFORMANCE_VIEW'],['EVENT_EDIT'],['SCHEDULE_PROPERTY_VIEW','TRAINING_TEAM_COMPETENCY_VIEW','MAINTENANCE_ASSIGN']].map(row=>[row as Permission[]]))('scoped Tools output is exactly unchanged for %s',async(permissions)=>{
  const access=profile(permissions.flat()),fields=scopedToolsReadFields(access)!;
  const doc=await readSharedDocumentFields('tools',fields);
  expect(projectToolsState(doc?.state,access,actor)).toEqual(projectToolsState(tools,access,actor));
  expect(calls.every(u=>u.searchParams.get('select')!=='*')).toBe(true);
  if(!permissions.flat().some(p=>p.startsWith('EVENT')))expect(fields).not.toContain('eventPlans');
 });
 it.each([['SHIFT_EXECUTION'],['HOUSEKEEPING_VIEW'],['FRONT_DESK_VIEW'],['GUEST_VIEW'],['SYSTEM_MEMORY'],['PAYMENT_REQUEST_CREATE'],['OPERATIONS_VIEW','EVENTS_VIEW']].map(row=>[row as Permission[]]))('House authorization/projection output is unchanged for %s',async(permissions)=>{
  const access=profile(permissions.flat()),fields=houseReadFields(access)!;
  const doc=await readCurrentHouseFields(fields);
  expect(projectHouseState(doc?.state,access,{id:'auth',personId:'person'})).toEqual(projectHouseState(house,access,{id:'auth',personId:'person'}));
  expect(calls.some(u=>u.pathname.includes('rpc/'))).toBe(false);
  if(!permissions.flat().includes('SYSTEM_MEMORY'))expect(fields).not.toContain('auditTrail');
 });
 it('current-attention snapshots exclude audit/history and event results with original revision/clock',async()=>{
  const baseline=await getSharedDocumentRaw('house'),before=bytes;calls=[];bytes=0;
  const current=await readCurrentHouseFields(currentDemandHouseFields),toolDoc=await readSharedDocumentFields('tools',currentDemandToolsFields);
  expect(current).toMatchObject({revision:baseline?.revision,updatedAt:baseline?.updatedAt,updatedBy:baseline?.updatedBy});
  for(const key of currentDemandHouseFields)expect((current?.state as Record<string,unknown>)[key]).toEqual(house[key]);
  expect(current?.state).not.toHaveProperty('auditTrail');expect(toolDoc?.state).not.toHaveProperty('eventPlans');
  expect(bytes).toBeLessThan(before/100);expect(calls).toHaveLength(2);
 });
 it('projection failure never falls back to downloading a full document',async()=>{
  failProjection=true;await expect(readCurrentHouseFields(currentDemandHouseFields)).rejects.toThrow();
  expect(calls).toHaveLength(1);expect(calls[0].pathname).not.toContain('rpc/');
 });
 it('full authority/ordinary canonical write entry remains full, not a partial state pretending freshness',async()=>{
  expect(scopedToolsReadFields(masterAccessProfile)).toBeNull();expect(houseReadFields(masterAccessProfile)).toBeNull();
  const doc=await getSharedDocumentRaw('tools');expect(doc?.state).toEqual(withApapachoLivePolicy(tools));expect(calls[0].searchParams.get('select')).toBe('*');
 });
});
