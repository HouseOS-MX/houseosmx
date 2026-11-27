import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BirthdayCoverageBridge} from '@/components/BirthdayCoverageBridge';
import {TomorrowLookAheadBridge} from '@/components/TomorrowLookAheadBridge';

const mocks=vi.hoisted(()=>({permissions:[] as string[],properties:['8335835769864192'],verification:'AUTHENTICATED',id:'synthetic-reader',full:vi.fn(),retained:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:mocks.id,role:'Reception'},profile:{id:'synthetic-profile',permissions:mocks.permissions,properties:mocks.properties},verification:mocks.verification})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{calendarEvents:[]}})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/overview'}));
vi.mock('@/lib/overview-guest-intelligence-client',async original=>({...await original<any>(),loadRetainedOverviewGuests:(...args:unknown[])=>mocks.retained(...args),loadOverviewGuestIntelligence:(...args:unknown[])=>mocks.full(...args)}));
let view:ReactTestRenderer|undefined;
const Screen=()=> <><BirthdayCoverageBridge/><TomorrowLookAheadBridge/></>;
const render=async()=>{await act(async()=>{view=create(<Screen/>)});};
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-23T18:00:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 mocks.permissions=['HOUSE_OVERVIEW_VIEW'];mocks.properties=['8335835769864192'];mocks.verification='AUTHENTICATED';mocks.id='synthetic-reader';
 mocks.full.mockReset().mockImplementation(()=>new Promise(()=>{}));mocks.retained.mockReset().mockImplementation(()=>new Promise(()=>{}));
 vi.stubGlobal('HTMLElement',class{});vi.stubGlobal('document',{body:{},querySelectorAll:()=>[]});vi.stubGlobal('window',Object.assign(new EventTarget(),{setInterval,clearInterval}));
 vi.stubGlobal('requestAnimationFrame',(callback:()=>void)=>{callback();return 1});vi.stubGlobal('cancelAnimationFrame',vi.fn());vi.stubGlobal('MutationObserver',class{observe(){}disconnect(){}});
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
it.each(['permission','property','verification'])('neither legacy Overview bridge requests protected guests without %s',async kind=>{
 if(kind!=='permission')mocks.permissions.push('GUEST_VIEW');
 if(kind==='property')mocks.properties=['other-synthetic-property'];if(kind==='verification')mocks.verification='UNAVAILABLE';
 await render();await act(async()=>{await vi.advanceTimersByTimeAsync(600000)});expect(mocks.full).not.toHaveBeenCalled();expect(mocks.retained).not.toHaveBeenCalled();expect(view!.toJSON()).toBeNull();
});
it('restarts only for the current authorized scope and stops both subscriptions when permission is withdrawn',async()=>{
 mocks.permissions.push('GUEST_VIEW');await render();expect(mocks.full).toHaveBeenCalledTimes(2);expect(mocks.retained).toHaveBeenCalledTimes(2);
 mocks.id='another-synthetic-reader';await act(async()=>view!.update(<Screen/>));expect(mocks.full).toHaveBeenCalledTimes(4);expect(mocks.retained).toHaveBeenCalledTimes(4);
 mocks.permissions=['HOUSE_OVERVIEW_VIEW'];await act(async()=>view!.update(<Screen/>));await act(async()=>{await vi.advanceTimersByTimeAsync(600000)});expect(mocks.full).toHaveBeenCalledTimes(4);expect(mocks.retained).toHaveBeenCalledTimes(4);
});
