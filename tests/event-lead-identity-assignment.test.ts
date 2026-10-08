import {describe,expect,it} from 'vitest';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import type {AccessProfile} from '@/config/access/permissions';
import type {RosterPerson,CalendarEvent} from '@/domain/tools';
const actor={id:'auth-owner',displayName:'Synthetic Owner',userCode:'01'},profile:AccessProfile={id:'owner',label:'Owner',mode:'USER',permissions:'ALL',properties:'ALL'};
const person:RosterPerson={id:'person-lead',authUserId:'auth-lead',userCode:'03',name:'Synthetic Lead',active:true,primaryFunction:'Activities',functions:['Activities'],phone:''};
const event:CalendarEvent={id:'event',type:'EVENT',title:'Synthetic event',date:'2099-10-03',start:'20:00',end:'22:00',location:'Synthetic',owner:person.name,status:'PUBLISHED',guestFacing:true};
const before={people:[person],calendarEvents:[event]},assign=(value:unknown)=>({...before,calendarEvents:[{...event,eventLeadPersonId:value}]});
describe('explicit Event Lead assignment boundary',()=>{
 it('allows an authorized manager to assign the canonical bound Person ID without changing owner or publication',()=>expect(sharedToolsDenial(before,assign(person.id),profile,actor)).toBeNull());
 it('requires publication authority for a published occurrence',()=>expect(sharedToolsDenial(before,assign(person.id),{...profile,permissions:['EVENT_EDIT']},actor)).toContain('EVENT_PUBLISH'));
 it('rejects a name, Auth ID, unknown Person or malformed assignment',()=>{for(const value of [person.name,person.authUserId,'missing',null,{}])expect(sharedToolsDenial(before,assign(value),profile,actor)).toContain('explicit login binding');});
 it('rejects an unbound, inactive or duplicated Auth binding',()=>{for(const people of [[{...person,authUserId:undefined}],[{...person,active:false}],[person,{...person,id:'duplicate'}]])expect(sharedToolsDenial({...before,people},{...assign(person.id),people},profile,actor)).toContain('explicit login binding');});
});
