import {expect,it} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {applyCaseTransition} from '@/domain/guest-case-lifecycle';
import {guestCaseRequirementProjection} from '@/domain/guest-recovery';
import {confirmsResolution,deskCaseActions,type DeskAction} from '@/domain/front-desk-guest-resolution';
import type {GuestCase} from '@/domain/types';

const complaint:GuestCase={id:'a',category:'Complaint',status:'OPEN',time:'2026-12-03T00:00:00Z',guest:'Synthetic guest',severity:'low',detail:'A replacement is requested',guestOwner:'Reception',opsOwner:'Reception',guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED'};
const actor={id:'staff-61',displayName:'Synthetic individual'};
const serviceTime='2026-12-03T00:15:00Z';
const reception:AccessProfile={id:'profile',label:'Reception',mode:'ROLE',permissions:rolePermissions.Reception,properties:['8335835769864192']};
const note='Replacement supplied at the front desk.';
const request:DeskAction={type:'CLOSE_GUEST_CASE',outcome:'HANDLED_AT_DESK',note};
const mutation={expectedVersion:0,operationId:'7bf1b452-92f6-4ba7-97d9-fce62db3d6c3'};
const close=(row:GuestCase,action:DeskAction=request)=>applyCaseTransition(row,action,mutation,actor,serviceTime);
it('retains the original case, operator, notes and unresolved external truths',()=>{
 const saved=close(complaint),intent={id:'a',action:request.type,request,actorId:actor.id,...mutation};
 expect(saved).toMatchObject({id:complaint.id,status:'RESOLVED',guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED',caseClosure:{at:serviceTime,actorId:actor.id,actorName:actor.displayName,note,outcome:'HANDLED_AT_DESK'}});
 expect(saved.lifecycleHistory?.at(-1)).toMatchObject({actorId:actor.id,actorName:actor.displayName,reason:note,from:{status:'OPEN'},to:{status:'RESOLVED'}});
 expect(guestCaseRequirementProjection(saved,true).status).toBe('WAITING_VERIFICATION');
 expect(confirmsResolution(saved,intent)).toBe(true);
 expect(confirmsResolution(saved,{...intent,actorId:'reception-role'})).toBe(false);
 expect(confirmsResolution(saved,{...intent,request:{...request,note:'Different reason entirely.'}})).toBe(false);
 expect(confirmsResolution(saved,{...intent,request:{...request,outcome:'GUEST_CONFIRMED_RECOVERY'}})).toBe(false);
 expect(close(saved)).toBe(saved);
 expect(()=>applyCaseTransition(saved,request,{...mutation,operationId:'another'},actor,serviceTime)).toThrow(/changed/);
});
it('records guest confirmation independently only when the outcome is explicitly chosen',()=>{
 const saved=close(complaint,{...request,outcome:'GUEST_CONFIRMED_RECOVERY'});
 expect(saved.guestOutcome).toBe('RECOVERED');expect(saved.followUpHistory).toEqual([{note,outcome:'RECOVERED',recordedAt:serviceTime,recordedBy:actor.displayName}]);
 expect(saved.operationalOutcome).toBeUndefined();
 expect(()=>close(complaint,{...request,note:'  '})).toThrow(/note/);
});
it.each<Partial<GuestCase>>([{category:'Safety'},{category:'Guest Conduct & Safety'},{category:'Wrong bed'},{category:'Cleaning obstruction'},{category:'Late checkout'},{category:'Room move turnover'},{category:'No-show'},{category:'Bed Bugs'},{category:'Unrecognized legacy category'},{containment:true},{blockedUnitIds:['bed']},{followUpStatus:'DUE'},{followUpDue:serviceTime},{guestOutcome:'NOT_RECOVERED'},{status:'WAITING_OPS',followUpStatus:'DUE'},{status:'FOLLOW_UP_PENDING'},{status:'RESOLVED'}])('preserves independent workflows and promised follow-up (%o)',change=>{
 const row={...complaint,...change};
 expect(deskCaseActions(row,reception)).not.toContain('CLOSE_GUEST_CASE');
 expect(()=>close(row)).toThrow();
});
it('lets Reception close a handled waiting complaint without scheduling or claiming a guest response',()=>{
 const waiting:GuestCase={...complaint,status:'WAITING_OPS'};
 expect(deskCaseActions(waiting,reception)).toContain('CLOSE_GUEST_CASE');
 expect(deskCaseActions(waiting,reception)).toContain('MARK_OPERATIONAL_RESTORED');
 const routed:GuestCase={...waiting,operationalHandoff:{operationId:'route-1',expectedVersion:0,requirementId:'task-1',recipientPersonId:'person-42',recipientName:'Synthetic recipient',senderUserId:actor.id,senderName:actor.displayName,requestedAt:serviceTime,instruction:'Check the outstanding repair.'}};
 expect(deskCaseActions(routed,reception)).not.toContain('CLOSE_GUEST_CASE');
 expect(()=>close(routed)).toThrow(/outstanding/);
 const saved=close(waiting);
 expect(saved).toMatchObject({status:'RESOLVED',guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED'});
 expect(saved.followUpDue).toBeUndefined();
 expect(deskCaseActions(waiting,{...reception,permissions:['GUEST_CASE_VIEW']})).not.toContain('CLOSE_GUEST_CASE');
});
it('uses actual property and capabilities independently of the role or person label',()=>{
 expect(deskCaseActions(complaint,reception)).toEqual(['CLOSE_GUEST_CASE','START_CARE']);
 expect(deskCaseActions(complaint,{...reception,properties:['another-property']})).toEqual([]);
 expect(deskCaseActions(complaint,{...reception,permissions:['GUEST_CASE_VIEW']})).toEqual([]);
 expect(deskCaseActions(complaint,{...reception,label:'A specifically authorized individual',permissions:['GUEST_CASE_VIEW','GUEST_CASE_CLOSE']})).toEqual(['CLOSE_GUEST_CASE']);
});
