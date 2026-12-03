import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {FrontDeskSavedHouseContext} from '@/components/FrontDeskSavedHouseContext';
const m=vi.hoisted(()=>({access:{verification:'AUTHENTICATED',profile:{permissions:'ALL',properties:['8335835769864192']} as any},read:vi.fn(),visible:null as any}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>m.access}));
vi.mock('@/lib/front-desk-source-read',async original=>({...await original<typeof import('@/lib/front-desk-source-read')>(),readFrontDeskSource:m.read}));
vi.mock('@/components/FrontDeskGuestExperience',()=>({FrontDeskGuestExperience:(props:any)=>{m.visible=props;return <span>{props.source.state}</span>}}));
const date='2026-12-01',at=date+'T20:00:00Z';
const snapshot=()=>({condition:{state:'CURRENT',asOf:at,source:'Saved canonical sources',data:{condition:'STABLE',dataHealth:'COMPLETE',reason:'Synthetic',controls:{pmsStatus:'LIVE',exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:0,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:0}}},priorities:{state:'CURRENT',asOf:at,source:'Canonical Requirements',data:{population:'COMPLETE',active:0,atRisk:0,criticalAtRisk:0,overdue:0,escalated:0,verificationRequired:0,governed:0,sourceTruth:0,governanceGaps:0,ambiguous:0}}});
const response=()=>({ok:true,status:200,body:{ok:true,date,property:{id:'8335835769864192'},houseCondition:snapshot()}});
let view:ReactTestRenderer|undefined;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(at));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);m.access={verification:'AUTHENTICATED',profile:{permissions:'ALL',properties:['8335835769864192']}};m.visible=null;m.read.mockReset().mockResolvedValue(response());});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
it('reads only while explicitly mounted and preserves original timestamps across a failed optional refresh',async()=>{
 expect(m.read).not.toHaveBeenCalled();await act(async()=>{view=create(<FrontDeskSavedHouseContext scope="one"/>)});expect(m.read).toHaveBeenCalledOnce();expect(m.visible.snapshot.condition.asOf).toBe(at);m.read.mockRejectedValue(Error('Unavailable'));await act(async()=>{await vi.advanceTimersByTimeAsync(60000)});expect(m.visible.source.state).toBe('LAST_CONFIRMED');expect(m.visible.snapshot.condition.asOf).toBe(at);
 await act(async()=>{await vi.advanceTimersByTimeAsync(840001)});expect(m.visible.source.state).toBe('UNAVAILABLE');expect(m.visible.snapshot.condition.asOf).toBe(at);
});
it.each(['malformed','wrong-property','wrong-date','future-clock','bad-controls'])('keeps %s evidence unavailable instead of current',async kind=>{
 const r:any=response();if(kind==='malformed')r.body.houseCondition={};if(kind==='wrong-property')r.body.property.id='other';if(kind==='wrong-date')r.body.date='2026-11-30';if(kind==='future-clock')r.body.houseCondition.condition.asOf=date+'T21:00:00Z';if(kind==='bad-controls')r.body.houseCondition.condition.data.controls.event=null;m.read.mockResolvedValue(r);await act(async()=>{view=create(<FrontDeskSavedHouseContext scope="one"/>)});expect(m.visible.snapshot).toBeNull();expect(m.visible.source.state).toBe('UNAVAILABLE');
});
it.each(['denied','unverified'])('does not request optional context for %s access',async kind=>{
 if(kind==='denied')m.access.profile.permissions=[];else m.access.verification='VERIFYING';await act(async()=>{view=create(<FrontDeskSavedHouseContext scope="one"/>)});expect(m.read).not.toHaveBeenCalled();expect(m.visible.snapshot).toBeNull();
});
it('never adopts a delayed optional reply from a different authorized scope',async()=>{
 let finish!:(value:any)=>void;m.read.mockImplementationOnce(()=>new Promise(r=>finish=r));await act(async()=>{view=create(<FrontDeskSavedHouseContext scope="old"/>)});m.read.mockResolvedValue({ok:false,status:503,body:{}});await act(async()=>view!.update(<FrontDeskSavedHouseContext scope="new"/>));await act(async()=>finish(response()));expect(m.visible.snapshot).toBeNull();expect(m.visible.source.state).toBe('UNAVAILABLE');
});
