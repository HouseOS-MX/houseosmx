import {describe,expect,it} from 'vitest';
import {canEditEventDebrief,isAssignedEventLead} from '@/domain/event-debrief-access';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import type {CalendarEvent,EventPlan,RosterPerson} from '@/domain/tools';

const property='8335835769864192',actor={id:'lead-login',userCode:'21'};
const event:CalendarEvent={id:'event',title:'Synthetic event',type:'EVENT',date:'2026-09-25',start:'20:00',end:'23:00',location:'Test',owner:'  Ana  ',eventLeadPersonId:'person',status:'PUBLISHED',guestFacing:true};
const plan:EventPlan={id:'plan',eventId:event.id,status:'PUBLISHED',intention:'',guestPromise:'',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:''};
const person:RosterPerson={id:'person',name:'ANA',userCode:'21',authUserId:actor.id,active:true,primaryFunction:'Activities',functions:['Activities'],phone:''};
const profile=(permissions:AccessProfile['permissions']=[]):AccessProfile=>({id:'test',label:'test',mode:'USER',permissions,properties:[property]});

describe('C event assignment authority',()=>{
 it('uses the explicit occurrence Person ID and bound login even without a role grant',()=>expect(canEditEventDebrief(profile(),actor,event,plan,[person],property)).toBe(true));
 it('does not grant access by permanent User Code without explicit login binding',()=>expect(isAssignedEventLead(actor,event,[{...person,authUserId:undefined}])).toBe(false));
 it('does not bypass a different explicit login binding with a matching code',()=>expect(isAssignedEventLead(actor,event,[{...person,authUserId:'other'}])).toBe(false));
 it('fails closed for a mismatched legacy code after explicit ID resolution',()=>expect(isAssignedEventLead(actor,event,[{...person,userCode:'22'}])).toBe(false));
 it.each(['Event Lead','Event Leads','Management','Unassigned','ANA'])('does not grant an owner label %s without explicit assignment',owner=>expect(isAssignedEventLead(actor,{...event,owner,eventLeadPersonId:undefined},[person])).toBe(false));
 it('preserves the assignment after a display-name change',()=>expect(isAssignedEventLead(actor,{...event,owner:'Old name'},[{...person,name:'Renamed'}])).toBe(true));
 it('denies an equivalent unassigned user',()=>expect(canEditEventDebrief(profile(rolePermissions.Reception),{id:'other',userCode:'22'},event,plan,[person],property)).toBe(false));
 it('fails closed for missing, inactive or ambiguous owner identity',()=>{for(const people of [[],[{...person,active:false}],[person,{...person,id:'duplicate'}]])expect(isAssignedEventLead(actor,event,people)).toBe(false)});
 it('fails closed for an ambiguous permanent User Code',()=>expect(isAssignedEventLead(actor,event,[{...person,authUserId:undefined},{...person,id:'other',name:'Other'}])).toBe(false));
 it('keeps property access mandatory for assigned leads and administrators',()=>{for(const permissions of [[],rolePermissions.Owner])expect(canEditEventDebrief({...profile(permissions),properties:[]},actor,event,plan,[person],property)).toBe(false)});
 it.each(['Owner','General Manager','Operations Manager'] as const)('preserves existing %s published-event authority without assignment',role=>expect(canEditEventDebrief(profile(rolePermissions[role]),{id:'admin',userCode:'01'},event,plan,[person],property)).toBe(true));
 it('does not grant general published-event writes from edit-only access',()=>expect(canEditEventDebrief(profile(['EVENT_EDIT']),{id:'other',userCode:'22'},event,plan,[person],property)).toBe(false));
 it('preserves an existing authorized draft editor',()=>expect(canEditEventDebrief(profile(['EVENT_EDIT']),{id:'other',userCode:'22'},event,{...plan,status:'DRAFT'},[person],property)).toBe(true));
 it('does not turn a maintenance owner into Event Lead authority',()=>expect(isAssignedEventLead(actor,{...event,type:'MAINTENANCE'},[person])).toBe(false));
});
