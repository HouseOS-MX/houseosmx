import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {latestResponsibilities, pendingBarResponsibilities, saveResponsibilityDefinition, type ResponsibilityInput} from '@/domain/schedule-responsibility-definitions';
import {assignResponsibility, ensureOperatingWeek, operatingWeek} from '@/domain/schedule-responsibilities';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import type {ToolsState} from '@/domain/tools';
import type {AccessProfile, Permission} from '@/config/access/permissions';

const week='2026-11-09',property='8335835769864192';
const empty=():ToolsState=>({scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:[
  {id:'bar-person',name:'Synthetic Bar person',active:true,functions:['Bar'],primaryFunction:'Bar',phone:''},
  {id:'bar-volunteer',name:'Synthetic Bar volunteer',active:true,functions:['Bar'],primaryFunction:'Bar',staffType:'VOLUNTEER',phone:''},
  {id:'fd-person',name:'Synthetic FD person',active:true,functions:['Front Desk'],primaryFunction:'Front Desk',phone:''}],
  calendarEvents:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const profile=(permissions:Permission[]|'ALL'='ALL',properties=[property]):AccessProfile=>({id:'editor',label:'Editor',mode:'USER',permissions,properties});
const configure=(state:ToolsState,id:string,patch:Partial<ResponsibilityInput>={})=>{
  const prior=latestResponsibilities(state).find(row=>row.responsibilityId===id)!;
  return saveResponsibilityDefinition(state,{responsibilityId:id,expectedRevision:prior.revision,department:'Bar',name:prior.slot.name,
    start:'17:00',end:'23:00',weekdays:[1,5],effectiveFrom:week,oneDay:false,active:true,...patch},()=>{throw Error('Must retain the canonical responsibility ID');});
};
const denial=(before:ToolsState,after:ToolsState,access=profile())=>sharedToolsDenial(before,after,access,{id:'editor',displayName:'Editor',userCode:'11'});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-02T18:00:00Z'));});
afterEach(()=>vi.useRealTimers());

it('offers exactly the two named Bar columns with empty hours/days and no recurring coverage on any future week',()=>{
  const state=empty(),before=JSON.stringify(state),pending=pendingBarResponsibilities(state);
  expect(pending.map(row=>row.slot.name)).toEqual(['Bar opening coverage','Bar volunteer coverage']);
  for(const row of pending)expect(row).toMatchObject({active:false,slot:{start:'',end:'',weekdays:[],eligibleFunctions:['Bar']}});
  for(const date of [week,'2026-11-16','2027-01-04'])expect(operatingWeek(state,date).slots.every(row=>row.department!=='Bar')).toBe(true);
  expect(JSON.stringify(state)).toBe(before);expect(state.scheduleAssignments).toEqual([]);
});
it('cannot staff an unset column or manufacture a recurring snapshot for it',()=>{
  const state=empty(),id=pendingBarResponsibilities(state)[0].responsibilityId;
  expect(()=>assignResponsibility(state,week,id,week,'bar-person',()=> 'fake')).toThrow(/unavailable/);
  const before=ensureOperatingWeek(state,week),forged=structuredClone(before);
  forged.scheduleTemplateWeeks![0].slots.push(pendingBarResponsibilities(state)[0].slot);
  expect(denial(before,forged)).not.toBeNull();expect(before.scheduleAssignments).toHaveLength(0);
});
it.each([{start:'',end:''},{weekdays:[]},{start:'00:00',end:'00:00'},{effectiveFrom:''},{effectiveFrom:'2026-11-02'}])('requires valid days, hours and protected effective week before activation: %j',patch=>{
  const state=empty(),before=JSON.stringify(state),id=pendingBarResponsibilities(state)[0].responsibilityId;
  expect(()=>configure(state,id,patch)).toThrow();expect(JSON.stringify(state)).toBe(before);
});
it('configures each existing canonical ID via normal versioned setup, with independent fresh readback and staffing',()=>{
  const before=empty(),ids=pendingBarResponsibilities(before).map(row=>row.responsibilityId);
  const first=configure(before,ids[0]),second=configure(first,ids[1],{start:'23:00',end:'02:00'});
  expect(denial(before,first,profile(['SCHEDULE_TEMPLATE_MANAGE']))).toBeNull();
  expect(denial(first,second,profile(['SCHEDULE_TEMPLATE_MANAGE']))).toBeNull();
  const fresh:ToolsState=JSON.parse(JSON.stringify(second));expect(pendingBarResponsibilities(fresh)).toHaveLength(0);
  expect(fresh.scheduleResponsibilityDefinitions?.map(row=>[row.responsibilityId,row.revision])).toEqual(ids.map(id=>[id,2]));
  let staffed=assignResponsibility(fresh,week,ids[0],week,'bar-person',()=> 'first');
  staffed=assignResponsibility(staffed,week,ids[1],week,'bar-volunteer',()=> 'second');
  expect(staffed.scheduleAssignments.map(row=>[row.templateSlotId,row.personId])).toEqual([[ids[0],'bar-person'],[ids[1],'bar-volunteer']]);
  expect(staffed.scheduleAssignments[1].endDate).toBe('2026-11-10');
  expect(denial(second,staffed,profile(['SCHEDULE_TEMPLATE_MANAGE']))).not.toBeNull();
  expect(assignResponsibility(fresh,week,ids[0],week,'fd-person',()=> 'cross').scheduleAssignments[0]).toMatchObject({function:'Bar',personId:'fd-person'});
});
it('preserves planned weeks, published assignments, People and history when configuring the new columns',()=>{
  let before=assignResponsibility(empty(),'2026-11-02','FD-STAFF-AM','2026-11-02','fd-person',()=> 'existing');
  before.scheduleAssignments[0].status='PUBLISHED';before.scheduleTemplateWeeks![0].published=true;
  before.schedulePublications={'2026-11-02':{weekStart:'2026-11-02',status:'PUBLISHED'}};
  const snapshot=JSON.stringify(before.scheduleTemplateWeeks),id=pendingBarResponsibilities(before)[0].responsibilityId,after=configure(before,id);
  expect(JSON.stringify(after.scheduleTemplateWeeks)).toBe(snapshot);expect(after.scheduleAssignments).toEqual(before.scheduleAssignments);
  expect(after.people).toEqual(before.people);expect(after.schedulePublications).toEqual(before.schedulePublications);
  expect(operatingWeek(after,'2026-11-02').slots.some(slot=>slot.id===id)).toBe(false);
});
it('retains planned-future-week protections and rejects permission/property bypasses',()=>{
  const before=empty(),id=pendingBarResponsibilities(before)[0].responsibilityId,after=configure(before,id);
  expect(denial(before,after,profile(['TOOLS_SCHEDULE','SHIFT_CREATE','SHIFT_EDIT','SHIFT_ASSIGN']))).toMatch(/SCHEDULE_TEMPLATE_MANAGE/);
  expect(denial(before,after,profile('ALL',['other-property']))).toMatch(/property/);
  before.schedulePublications={[week]:{weekStart:week,status:'PUBLISHED'}};
  expect(()=>configure(before,id)).toThrow(/2026-11-16/);
});
it('does not duplicate an independently saved exact-name column or resurrect a configured/deactivated column',()=>{
  const before=empty(),source=pendingBarResponsibilities(before)[0];
  const custom=saveResponsibilityDefinition(before,{department:'Bar',name:source.slot.name,start:'17:00',end:'23:00',weekdays:[5],effectiveFrom:week,oneDay:false,active:true},()=> 'RSP-existing');
  expect(pendingBarResponsibilities(custom).map(row=>row.slot.name)).toEqual(['Bar volunteer coverage']);
  const configured=configure(before,source.responsibilityId),stopped=configure(configured,source.responsibilityId,{active:false,effectiveFrom:'2026-11-16'});
  expect(pendingBarResponsibilities(stopped).some(row=>row.responsibilityId===source.responsibilityId)).toBe(false);
  expect(stopped.scheduleResponsibilityDefinitions).toHaveLength(2);
});
