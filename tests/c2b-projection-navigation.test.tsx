import React from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
import {positions,rolePermissions,type AccessProfile,type Position} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {projectToolsState,prepareScopedToolsWrite} from '@/server/scoped-tools-access';
const session=vi.hoisted(()=>({profile:null as AccessProfile|null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:session.profile,user:{id:'auth',role:'Volunteer',displayName:'Synthetic'},logout:vi.fn()})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/tools/schedule',useRouter:()=>({push:vi.fn(),prefetch:vi.fn()})}));
import {ToolsNav} from '@/components/ToolsNav';
import {MobileNavigation} from '@/components/MobileNavigation';
const profileForRole=(role:Position,_properties:string[])=>profile(rolePermissions[role]);
const property='8335835769864192',actor={id:'auth'},own={id:'self',authUserId:'auth',active:true,primaryFunction:'Bar',functions:['Bar']};
const profile=(permissions:AccessProfile['permissions']):AccessProfile=>({id:'fixture',label:'Fixture',mode:'USER',properties:[property],permissions});
const state={people:[own,{id:'other',active:true,primaryFunction:'Cleaning',functions:['Cleaning']}],scheduleAssignments:[{id:'own',personId:'self',function:'Bar',date:'2026-10-09'},{id:'other',personId:'other',function:'Cleaning',date:'2026-10-09'}],scheduleTemplateWeeks:[{id:'week',propertyId:property,slots:[{id:'bar',department:'Bar'},{id:'clean',department:'Cleaning'}],overrides:{'bar:2026-10-09':{start:'09:00',end:'10:00'},'clean:2026-10-09':{start:'10:00',end:'11:00'}}},{id:'foreign',propertyId:'OTHER',slots:[],overrides:{}}],scheduleResponsibilityDefinitions:[{id:'bar',propertyId:property,slot:{department:'Bar'}},{id:'clean',propertyId:property,slot:{department:'Cleaning'}}],marketingItems:[{id:'hidden'}]};
afterEach(()=>vi.unstubAllGlobals());
it('missing, inactive and duplicate Auth bindings fail closed without name/code fallback',()=>{
 for(const people of [[],[{...own,authUserId:undefined,userCode:'12'}],[{...own,active:false}],[own,{...own,id:'duplicate'}]]){
  const projected=projectToolsState({...state,people},profile(['SCHEDULE_OWN_VIEW']),actor) as any;
  expect(projected.scheduleAssignments).toEqual([]);expect(projected).not.toHaveProperty('marketingItems');
 }
});
it('department templates/overrides/responsibility context include only canonical Work Profile membership and this property',()=>{
 const projected=projectToolsState(state,profile(['SCHEDULE_DEPARTMENT_VIEW']),actor) as any;
 expect(projected.scheduleTemplateWeeks).toHaveLength(1);expect(projected.scheduleTemplateWeeks[0].slots.map((row:any)=>row.id)).toEqual(['bar']);expect(Object.keys(projected.scheduleTemplateWeeks[0].overrides)).toEqual(['bar:2026-10-09']);expect(projected.scheduleResponsibilityDefinitions.map((row:any)=>row.id)).toEqual(['bar']);
});
it('missing or noncanonical department membership never turns undefined/free-text functions into a grant',()=>{
 for(const primaryFunction of [undefined,'Reception']){const projected=projectToolsState({...state,people:[{...own,primaryFunction,functions:[]}],scheduleAssignments:[{id:'unclassified',function:primaryFunction}]},profile(['SCHEDULE_DEPARTMENT_VIEW']),actor) as any;expect(projected.scheduleAssignments).toEqual([]);expect(projected.scheduleTemplateWeeks[0].slots).toEqual([]);}
});
it('department template delta preserves hidden slots/overrides and rejects foreign overrides, metadata and deletion',()=>{
 const p=profile(['SCHEDULE_DEPARTMENT_VIEW','SHIFT_EDIT']),projected=projectToolsState(state,p,actor) as any,week=projected.scheduleTemplateWeeks[0];
 const good=prepareScopedToolsWrite(state,{scheduleTemplateWeeks:[{...week,overrides:{'bar:2026-10-09':{start:'08:00',end:'10:00'}}}]},p,actor);
 expect(good.denial).toBeNull();const saved=(good.state.scheduleTemplateWeeks as any[])[0];expect(saved.slots).toEqual(state.scheduleTemplateWeeks[0].slots);expect(saved.overrides['clean:2026-10-09']).toEqual(state.scheduleTemplateWeeks[0].overrides['clean:2026-10-09']);
 for(const submitted of [[],[{...week,published:true}],[{...week,overrides:{'clean:2026-10-09':{start:'07:00',end:'10:00'}}}]])expect(prepareScopedToolsWrite(state,{scheduleTemplateWeeks:submitted},p,actor).denial).toBeTruthy();
});
it('narrow delta cannot alter People, inject hidden collections or change Calendar population scope',()=>{
 const p=profile(['SCHEDULE_OWN_VIEW','EVENT_EDIT']);
 for(const submitted of [{people:[{...own,name:'Forged'}]},{marketingItems:[]},{calendarEvents:[{id:'bad',type:'SPECIAL_DATE'}]}])expect(prepareScopedToolsWrite({...state,calendarEvents:[],eventPlans:[]},submitted,p,actor).denial).toBeTruthy();
});
it.each(positions)('%s navigation and direct route use one effective profile and property scope',role=>{
 vi.stubGlobal('React',React);session.profile=profileForRole(role as Position,[property]);
 const html=renderToString(<ToolsNav/>);
 for(const path of ['/tools/schedule','/tools/training','/tools/maintenance','/tools/events'])expect(html.includes(`href="${path}"`)).toBe(canAccessProductionPath(session.profile,path));
 session.profile={...session.profile,properties:['OTHER']};expect(renderToString(<ToolsNav/>)).not.toContain('href=');expect(canAccessProductionPath(session.profile,'/tools/schedule')).toBe(false);
});
it('null profile never exposes initial links and ordinary mobile roles have useful direct destinations',()=>{
 vi.stubGlobal('React',React);session.profile=null;expect(renderToString(<ToolsNav/>)).not.toContain('href=');expect(renderToString(<MobileNavigation/>)).not.toContain('Schedule</span>');
 for(const [role,label] of [['Cleaning','Cleaning'],['Bar','Bar'],['Volunteer','Schedule']] as const){session.profile=profileForRole(role,[property]);expect(renderToString(<MobileNavigation/>)).toContain(`${label}</span>`);}
});
