import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';
import {FrontDeskRoomMoveReconciliation} from '@/components/FrontDeskRoomMoveReconciliation';
import {roomMoveCaseSafetyKey,roomMovePhysicalReconciled} from '@/domain/room-move-physical-reconciliation';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
const f=vi.hoisted(()=>({profile:{permissions:'ALL',properties:['8335835769864192'] } as any,state:{guestCases:[],operatingDate:'2026-11-12'} as any,request:vi.fn(),reload:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:f.profile})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:f.state,sync:{status:'SYNCED',revision:10}})}));
const at='2026-11-12T16:00:00Z',workId='turnover-2026-11-12-123-3';
const queue={ok:true,date:'2026-11-12',asOf:at,sourceFreshness:'LIVE',turnover:[{id:workId,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'123-3',houseRoomId:'room-25',mappingConfidence:'EXACT_LABEL',workReleased:true,roomOccupied:false,roomBlocked:false}],arrivalReadiness:[]} as any;
let view:ReactTestRenderer|undefined;const output=(n:any):string=>typeof n==='string'?n:(n?.children||[]).map(output).join('');
const render=async(work:any={})=>{await act(async()=>{view=create(<FrontDeskRoomMoveReconciliation queue={queue} work={work} workRevision={2}/>);});};
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(at));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{location:{reload:f.reload}});f.request=vi.fn();vi.stubGlobal('fetch',f.request);f.reload.mockClear();f.profile={id:'synthetic-frontdesk',mode:'USER',permissions:'ALL',properties:['8335835769864192']};
 f.state={operatingDate:'2026-11-12',guestCases:[{id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-11-10',reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic Guest',time:'2026-11-10T19:35:00Z',severity:'medium',detail:'Move',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-25',blockedUnitIds:['123-3'],guestOutcome:'UNKNOWN'}]};
});afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
async function confirm(){await act(async()=>{view!.root.findByType('textarea').props.onChange({target:{value:'Exact bed physically inspected and current assignment reconciled'}});view!.root.findByProps({type:'checkbox'}).props.onChange({target:{checked:true}});});}
it('requires explicit physical confirmation and note, shows the receipt, and finds canonical proof after reopening',async()=>{
 await render();expect(f.request).not.toHaveBeenCalled();const save=()=>view!.root.findAllByType('button').find(n=>output(n)==='Reconcile for Cleaning')!;
 expect(save().props.disabled).toBe(true);await confirm();expect(save().props.disabled).toBe(false);
 f.request.mockImplementationOnce(async(_url,init)=>{const command=JSON.parse(init.body),row=f.state.guestCases[0];row.roomMovePhysicalReconciliations=[{...command,caseSafetyKey:roomMoveCaseSafetyKey(row),originalRequirementId:'original-guest',propertyId:'8335835769864192',unitId:'123-3',sourceRef:workId,requirementId:'current-turnover',reconciledAt:at,sourceAt:at,sourceRevision:20,actorId:'synthetic-frontdesk',actorName:'Synthetic Front Desk'}];return Response.json({ok:true,auditId:'synthetic-audit',reconciliation:{caseId:row.id,workId}});});
 await act(async()=>{await save().props.onClick();});expect(output(view!.toJSON())).toContain('Physical reconciliation saved');expect(output(view!.toJSON())).toContain('Guest case remains open');
 const reload=view!.root.findAllByType('button').find(n=>output(n)==='Reload saved work')!;await act(async()=>reload.props.onClick());expect(f.reload).toHaveBeenCalledOnce();
 await act(async()=>view!.unmount());view=undefined;
 const reopenedWork={[workId]:{status:'OPEN' as const,evidence:[],updatedAt:at}};
 await render(reopenedWork);
 expect(roomMovePhysicalReconciled(f.state.guestCases[0],roomMoveBlockContext(queue,reopenedWork))).toBe(true);
 expect(view!.toJSON()).toBeNull();expect(f.state.guestCases[0].status).toBe('OPEN');expect(f.request).toHaveBeenCalledTimes(1);
});
it('shows an uncertain result, locks repetition and requires explicit canonical reload',async()=>{
 await render();await confirm();f.request.mockRejectedValueOnce(Error('Save outcome uncertain; review saved work'));
 await act(async()=>view!.root.findAllByType('button').find(n=>output(n)==='Reconcile for Cleaning')!.props.onClick());
 expect(output(view!.toJSON())).toContain('uncertain');expect(view!.root.findAllByType('button').find(n=>output(n)==='Reconcile for Cleaning')!.props.disabled).toBe(true);expect(f.request).toHaveBeenCalledTimes(1);
});
it.each([null,[],['GUEST_VIEW'],['HOUSEKEEPING_VIEW']])('does not offer physical reconciliation to unauthorized profiles %j',async permissions=>{f.profile=permissions===null?null:{...f.profile,permissions};await render();expect(view!.toJSON()).toBeNull();expect(f.request).not.toHaveBeenCalled();});

it.each([
 {workReleased:false},{roomOccupied:true},{roomBlocked:true},{mappingConfidence:'UNMAPPED'},
])('omits a physical action for an ineligible turnover %j',async patch=>{
 const source={...queue,turnover:[{...queue.turnover[0],...patch}]};
 await act(async()=>{view=create(<FrontDeskRoomMoveReconciliation queue={source} work={{}} workRevision={2}/>)});
 expect(view!.toJSON()).toBeNull();expect(f.request).not.toHaveBeenCalled();
});

it('keeps actionable discrepancies on the same bed independently targeted',async()=>{
 const first={...f.state.guestCases[0],location:'Room 25 · Bed 3'},second={...first,id:'FD-AUTO-MOVE-SECOND-123-3-2026-11-11',reservationID:'SECOND',status:'WAITING_OPS'};
 f.state.guestCases=[first,second];const before=JSON.stringify(f.state);await render();
 const records=view!.root.findAllByType('details');
 expect(records.map(n=>n.props['data-room-move-case'])).toEqual([first.id,second.id]);
 for(const record of records)expect(output(record.findByType('summary'))).toContain('Room 25 · Bed 3');
 expect(output(view!.toJSON())).not.toContain('Room-move exceptions');
 expect(f.request).not.toHaveBeenCalled();expect(JSON.stringify(f.state)).toBe(before);
 const target=records[1];await act(async()=>{target.findByType('textarea').props.onChange({target:{value:'Second exact physical record checked'}});target.findByProps({type:'checkbox'}).props.onChange({target:{checked:true}});});
 expect(records[0].findAllByType('button').find(n=>output(n)==='Reconcile for Cleaning')!.props.disabled).toBe(true);
 f.request.mockImplementationOnce(async(_url,init)=>{const body=JSON.parse(init.body);return Response.json({ok:true,auditId:'synthetic',reconciliation:{caseId:body.caseId,workId:body.workId}});});
 await act(async()=>{await target.findAllByType('button').find(n=>output(n)==='Reconcile for Cleaning')!.props.onClick();});
 expect(f.request).toHaveBeenCalledOnce();const command=JSON.parse(f.request.mock.calls[0][1].body);expect(command.caseId).toBe(second.id);expect(command.workId).toBe(workId);expect(command.expectedHouseRevision).toBe(10);expect(command.expectedWorkRevision).toBe(2);expect(command.note).toBe('Second exact physical record checked');expect(first.status).toBe('OPEN');
});
it('omits unbound and malformed records and their history while retaining the genuine bed action',async()=>{
 const first={...f.state.guestCases[0],location:'Room 25 · Bed 3'},unbound={...first,id:'manual-room-move',reservationID:'OTHER'},missing={...first,id:'FD-AUTO-MOVE-SECOND-123-4-2026-11-10',reservationID:'SECOND',blockedUnitIds:['123-4'],location:'Room 25 · Bed 4'};
 const before=JSON.stringify([first,unbound,missing]);f.state.guestCases=[first,unbound,missing];await render();
 expect(view!.root.findAllByType('details').map(n=>n.props['data-room-move-case'])).toEqual([first.id]);
 expect(view!.root.findAllByProps({'data-room-move-history':true})).toHaveLength(0);
 expect(JSON.stringify(view!.toJSON())).not.toContain(unbound.id);
 expect(JSON.stringify(view!.toJSON())).not.toContain(missing.id);
 expect(JSON.stringify(f.state.guestCases)).toBe(before);expect(f.request).not.toHaveBeenCalled();
});

it('omits a routine move both before and after the turnover source catches up',async()=>{
 vi.setSystemTime(new Date('2026-11-12T16:00:05Z'));
 const row={...f.state.guestCases[0],id:'FD-AUTO-MOVE-SYNTHETIC-123-3-2026-11-12',time:'2026-11-12T16:00:02Z',followUpStatus:'NOT_REQUIRED',detail:'Cloudbeds assignment moved from Room 25 Bed 3 to Room 25 Bed 6. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.'};
 f.state.guestCases=[row];const before=JSON.stringify(row),moveId='room-move:2026-11-12:SYNTHETIC:123-3>123-6';
 const source={...queue,property:{id:'8335835769864192',name:'Synthetic'},housekeepingAvailable:true,turnover:[{...queue.turnover[0],reservationID:'SYNTHETIC',readinessReason:'ROOM_MOVE',roomMoveId:moveId,assignmentChangedAt:'2026-11-12T15:50:00Z',previousRoomIDs:['123-3'],requirementSourceRef:workId+':move:'+moveId,releaseState:'RELEASED',sourceObservedAt:at}]};
 await act(async()=>{view=create(<FrontDeskRoomMoveReconciliation queue={source} work={{}} workRevision={2}/>)});
 expect(view!.toJSON()).toBeNull();
 const newer={...source,asOf:'2026-11-12T16:00:04Z',turnover:source.turnover.map((item:CloudbedsWorkItem)=>({...item,sourceObservedAt:'2026-11-12T16:00:04Z'}))};
 await act(async()=>view!.update(<FrontDeskRoomMoveReconciliation queue={newer} work={{}} workRevision={2}/>));
 expect(view!.toJSON()).toBeNull();expect(f.request).not.toHaveBeenCalled();expect(JSON.stringify(row)).toBe(before);
});
