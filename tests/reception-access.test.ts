import {beforeEach,expect,it,vi} from 'vitest';
import {personalHandoverAccess} from '@/domain/handover-context';
import {houseNavigation} from '@/config/house-navigation';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {projectToolsState} from '@/server/scoped-tools-access';

const f=vi.hoisted(()=>({people:vi.fn(),assignment:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:f.people}));
vi.mock('@/server/access-assignments',()=>({getUserAccessAssignment:f.assignment}));
const user={id:'synthetic-desk',userCode:'41',role:'Reception',displayName:'Test',active:true,createdAt:''};
const person={id:'person-test',authUserId:user.id,userCode:user.userCode,primaryFunction:'Front Desk',active:true};
const properties=['8335835769864192'];
beforeEach(()=>{
 vi.resetAllMocks();
 f.assignment.mockResolvedValue({permissions:'ROLE_DEFAULT',properties});
 f.people.mockResolvedValue({state:{people:[person]}});
});
it.each([
 {permissions:'ROLE_DEFAULT'},
 {permissions:'ALL'},
 {permissions:['FRONT_DESK_VIEW','GUEST_CASE_VIEW','GUEST_CASE_CREATE','TOOLS','TRAINING_CREATE','BAR_VIEW','MAINTENANCE_ASSIGN','MAINTENANCE_COMPLETE','SCHEDULE_PUBLISH']}
])('restricts a linked Reception operator to three modules (%j)',async ({permissions})=>{
 f.assignment.mockResolvedValue({permissions,properties});
 const profile=await resolvedAccessProfileForUser(user);
 expect(profile?.frontDeskOnly).toBe(true);
 const links=houseNavigation.flatMap(group=>group.items.map(([href])=>href));
 expect(links.filter(href=>canAccessProductionPath(profile,href))).toEqual(['/app','/operations/guest-care','/tools/maintenance']);
 for(const path of ['/tools/schedule','/tools/reports/house-scorecard','/operations/events/123','/operations/capacity','/operations/staff-overview/handover','/tools/users','/operations/guest-intelligence','/operations/automation'])
  expect(canAccessProductionPath(profile,path)).toBe(false);
 expect(profile?.permissions).toContain('GUEST_CASE_CREATE');
 for(const p of ['TOOLS','BAR_VIEW','SCHEDULE_PUBLISH','TRAINING_CREATE','MAINTENANCE_ASSIGN','MAINTENANCE_COMPLETE','MAINTENANCE_VERIFY','MAINTENANCE_HISTORY_VIEW'])expect(profile?.permissions).not.toContain(p);
 const ticket=(actorUserId:string)=>({id:actorUserId,humanAttribution:{created:{actorUserId}}});
 expect(projectToolsState({maintenanceTickets:[ticket(user.id),ticket('other')]},profile!,user)).toMatchObject({maintenanceTickets:[ticket(user.id)]});
});
it('retains existing personal handovers inside Front Desk without staff overview or the team queue',async()=>{
 const profile=await resolvedAccessProfileForUser(user);
 expect(personalHandoverAccess(profile)).toBe(true);
 expect(profile?.permissions).not.toContain('STAFF_OVERVIEW_VIEW');
 expect(profile?.permissions).not.toContain('HANDOVER_VIEW');
 expect(canAccessProductionPath(profile,'/operations/staff-overview')).toBe(false);
 f.assignment.mockResolvedValue({permissions:['FRONT_DESK_VIEW','SHIFT_EXECUTION'],properties});
 expect(personalHandoverAccess(await resolvedAccessProfileForUser(user))).toBe(false);
});
it('does not replace property or guest restrictions',async()=>{
 f.assignment.mockResolvedValue({permissions:['FRONT_DESK_VIEW'],properties:[]});
 expect(canAccessProductionPath(await resolvedAccessProfileForUser(user),'/app')).toBe(false);
 f.assignment.mockResolvedValue({permissions:['FRONT_DESK_VIEW'],properties});
 expect(canAccessProductionPath(await resolvedAccessProfileForUser(user),'/operations/guest-care')).toBe(false);
});
it('keeps Night and management distinct even with Reception shifts or the same name',async()=>{
 for(const role of ['General Manager','Front Desk Lead','Night Staff','Owner','Operations Manager']){
  expect((await resolvedAccessProfileForUser({...user,role}))?.frontDeskOnly).toBeUndefined();
 }
 expect(f.people).not.toHaveBeenCalled();
 f.people.mockResolvedValue({state:{people:[{...person,primaryFunction:'Night',functions:['Front Desk']},{...person,authUserId:'someone-else'}]}});
 expect((await resolvedAccessProfileForUser(user))?.frontDeskOnly).toBeUndefined();
});
it('rejects ambiguous bindings and propagates lookup failures',async()=>{
 f.people.mockResolvedValue({state:{people:[person,person]}});
 expect(await resolvedAccessProfileForUser(user)).toBeNull();
 f.people.mockRejectedValue(Error('Directory unavailable'));
 await expect(resolvedAccessProfileForUser(user)).rejects.toThrow('Directory unavailable');
});

it('shares simultaneous roster reads but never reuses a completed access decision',async()=>{
 const profiles=await Promise.all([resolvedAccessProfileForUser(user),resolvedAccessProfileForUser({...user,id:'other'})]);
 expect(f.people).toHaveBeenCalledTimes(1);
 expect(profiles[0]?.frontDeskOnly).toBe(true);
 expect(profiles[1]?.frontDeskOnly).toBeUndefined();
 f.people.mockResolvedValue({state:{people:[{...person,primaryFunction:'Night'}]}});
 expect((await resolvedAccessProfileForUser(user))?.frontDeskOnly).toBeUndefined();
 expect(f.people).toHaveBeenCalledTimes(2);
});
