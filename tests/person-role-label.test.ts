import {describe,it,expect} from 'vitest';
import {projectPersonRoles,personRoleText,staffTypeText} from '@/domain/person-role-label';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import type {AccessProfile} from '@/config/access/permissions';
describe('assigned access role presentation',()=>{
 const people=[{id:'p1',authUserId:'u1'},{id:'p2'},{id:'p3',authUserId:'missing'}];
 const users=[{id:'u1',role:'General Manager',active:true}];
 it('uses the explicit account role, never the work function or name',()=>{expect(projectPersonRoles(people,users,{})[0]).toMatchObject({role:'General Manager',state:'LINKED'});expect(projectPersonRoles(people,users,{})[1]).toMatchObject({role:null,state:'UNLINKED'});});
 it('does not silently replace a broken account link',()=>{expect(projectPersonRoles(people,users,{})[2]).toMatchObject({role:null,state:'UNAVAILABLE'});});
 it('shows suspended access explicitly',()=>{expect(personRoleText(projectPersonRoles(people,[{...users[0],active:false}],{})[0])).toContain('access suspended');});
 it('distinguishes custom permissions from role defaults',()=>{expect(projectPersonRoles(people,users,{u1:{permissions:'ROLE_DEFAULT'}})[0].customPermissions).toBe(false);expect(personRoleText(projectPersonRoles(people,users,{u1:{permissions:[]}})[0])).toContain('custom permissions');});
 it('never guesses staff type or access during unavailable reads',()=>{expect(staffTypeText(undefined)).toBe('Staff type not recorded');expect(personRoleText(undefined)).toBe('Access role unavailable');expect(staffTypeText('VOLUNTEER')).toBe('Volunteer');});
 it('staff-type edits require existing USER_EDIT authority and reject invented types',()=>{
  const before={people:[{id:'p1'}]},actor={id:'u',displayName:'Test',userCode:'01'};
  const profile={id:'p',label:'p',mode:'USER',permissions:[],properties:'ALL'} as AccessProfile;
  expect(sharedToolsDenial(before,{people:[{id:'p1',staffType:'VOLUNTEER'}]},profile,actor)).toContain('USER_EDIT');
  const allowed={...profile,permissions:['USER_EDIT']} as AccessProfile;
  expect(sharedToolsDenial(before,{people:[{id:'p1',staffType:'STAFF'}]},allowed,actor)).toBeNull();
  expect(sharedToolsDenial(before,{people:[{id:'p1',staffType:'VOLUNTEER'}]},allowed,actor)).toMatch(/volunteer profile action/);
  expect(sharedToolsDenial(before,{people:[{id:'p1',staffType:'OWNER'}]},allowed,actor)).toBe('Invalid staff type.');
 });
});
