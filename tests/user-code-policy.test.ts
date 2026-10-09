import {describe,expect,it} from 'vitest';
import {availableUserCodes,nextAvailableUserCode,validAccessCode} from '@/domain/user-code-policy';
import {preserveCanonicalPeopleIdentity} from '@/domain/people-identity-guard';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {masterAccessProfile} from '@/config/access/permissions';
const codes=Array.from({length:43},(_,i)=>String(i+1).padStart(2,'0'));
const base=()=>({users:codes.filter(code=>Number(code)<4||Number(code)>20).map(userCode=>({userCode})),people:codes.map(userCode=>({userCode})),retiredUserCodes:[] as string[],recyclableUserCodes:[] as string[]});
describe('current assignment / certified recycling policy',()=>{
 it('reserves all legacy snapshots and selects the lowest never-issued code 44',()=>{expect(nextAvailableUserCode(base())).toBe('44');});
 it.each(['04','08','12','20'])('legacy historical %s remains reserved without certification',code=>{expect(availableUserCodes(base())).not.toContain(code);});
 it('a certified release becomes available even with a historical Person snapshot',()=>{const input=base();input.users=input.users.filter(row=>row.userCode!=='35');input.recyclableUserCodes=['35'];expect(nextAvailableUserCode(input)).toBe('35');});
 it('certification persists while its code is held and does not mean free',()=>{const input=base();input.recyclableUserCodes=['35'];expect(availableUserCodes(input)).not.toContain('35');expect(nextAvailableUserCode(input)).toBe('44');});
 it('inactive Auth assignments are still occupied',()=>{expect(availableUserCodes({users:[{userCode:'01',active:false}],people:[]} as never)).not.toContain('01');});
 it('permanently retired codes are never allocated',()=>{const input=base();input.retiredUserCodes=['44'];expect(nextAvailableUserCode(input)).toBe('45');});
 it('overlapping certifications fail closed',()=>{const input=base();input.retiredUserCodes=['35'];input.recyclableUserCodes=['35'];expect(()=>availableUserCodes(input)).toThrow('Reconciliation');});
 it.each(['00','','100','a1'])('rejects invalid certified %j',code=>{expect(validAccessCode(code)).toBe(false);expect(()=>availableUserCodes({...base(),recyclableUserCodes:[code]})).toThrow();});
 it('exhaustion is explicit and never emits 00 or 100',()=>{expect(()=>nextAvailableUserCode({users:[],people:Array.from({length:99},(_,i)=>({userCode:String(i+1).padStart(2,'0')}))})).toThrow('No eligible');});
 it('a NULL inactive Auth without certification does not erase the last historical reservation',()=>{const input=base();input.users=input.users.filter(row=>row.userCode!=='35');expect(nextAvailableUserCode(input)).toBe('44');});
 it('new code-less People consume no number',()=>{const input=base();input.people.push({} as never);expect(nextAvailableUserCode(input)).toBe('44');});
 it('duplicate historical/current Person labels are legal and do not duplicate current authority',()=>{const input=base();input.people.push({userCode:'35'});input.recyclableUserCodes=['35'];expect(nextAvailableUserCode(input)).toBe('44');});
 it('generic identity guard preserves binding, snapshot and both server classifications',()=>{const current={people:[{id:'A',authUserId:'auth-A',userCode:'35'}],retiredUserCodes:['04'],recyclableUserCodes:['35']};expect(preserveCanonicalPeopleIdentity(current,{people:[{id:'A',authUserId:'auth-B',userCode:'44'},{id:'B',authUserId:'auth-A',userCode:'35'}],retiredUserCodes:[],recyclableUserCodes:['04']})).toEqual({...current,people:[current.people[0],{id:'B'}]});});
 it.each(['retiredUserCodes','recyclableUserCodes','pendingUserCodeReleases'])('generic clients cannot change %s even with Full Access',key=>{const before={people:[],retiredUserCodes:[],recyclableUserCodes:[]};expect(sharedToolsDenial(before,{...before,[key]:['35']},masterAccessProfile,{id:'admin',displayName:'Synthetic',userCode:'01'})).toContain('server-owned');});
 it('generic clients cannot manufacture a current/latest Person code',()=>{expect(sharedToolsDenial({people:[{id:'A',active:true}]},{people:[{id:'A',active:true,userCode:'35'}]},masterAccessProfile,{id:'admin',displayName:'Synthetic',userCode:'01'})).toContain('server-owned');});
});

describe('pending quarantine always overrides historical certification',()=>{
 it('pending + recyclable is unavailable',()=>{const input={...base(),users:base().users.filter(u=>u.userCode!=='35'),recyclableUserCodes:['35'],pendingUserCodeReleases:['35']};expect(availableUserCodes(input)).not.toContain('35');expect(nextAvailableUserCode(input)).toBe('44');});
 it('pending blocks a never-issued-looking code',()=>{expect(nextAvailableUserCode({users:[],people:[],pendingUserCodeReleases:['01']})).toBe('02');});
 it('pending + retired fails closed',()=>{expect(()=>availableUserCodes({users:[],people:[],retiredUserCodes:['35'],pendingUserCodeReleases:['35']})).toThrow('Reconciliation');});
 it.each(['00','100','x1',''])('invalid pending %s fails closed',code=>{expect(()=>availableUserCodes({users:[],people:[],pendingUserCodeReleases:[code]})).toThrow('Reconciliation');});
 it('generic identity preservation retains quarantine and cannot manufacture it',()=>{const current={people:[{id:'A',authUserId:'auth-A',userCode:'35'}],retiredUserCodes:[],recyclableUserCodes:['35'],pendingUserCodeReleases:['35']};expect(preserveCanonicalPeopleIdentity(current,{...current,pendingUserCodeReleases:[]})).toEqual(current);expect(preserveCanonicalPeopleIdentity({people:[]},{people:[],pendingUserCodeReleases:['35']})).not.toHaveProperty('pendingUserCodeReleases');});
});
