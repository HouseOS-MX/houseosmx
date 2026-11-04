import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {readFileSync} from 'node:fs';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
const session=vi.hoisted(()=>({role:'Owner',active:true,verification:'AUTHENTICATED',permissions:'ALL' as string[]|'ALL',properties:['8335835769864192']}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-brief-reader',role:session.role,active:session.active},verification:session.verification,profile:{id:'synthetic-brief-reader',permissions:session.permissions,properties:session.properties}})}));
// Staff Overview intentionally has no mutable House runtime. An explicit date must suffice.
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>{throw Error('Staff must not mount the mutable House runtime')}}));
import {OverviewOperationalSurface} from '@/components/OverviewOperationalSurface';
import {DailyBriefNarrative} from '@/components/DailyBriefNarrative';
import {HouseGuestExperienceSnapshotProvider} from '@/components/HouseGuestExperiencePulse';
let renderer:ReactTestRenderer|undefined;
const date='2026-11-03',stamp='2026-11-04T08:00:00Z';
const data=()=>overviewOperationalFixture({date,asOf:stamp});
const publication={date,generatedAt:stamp,sourceSnapshotGeneratedAt:stamp,operationalView:{sections:[{title:'Synthetic retained brief',paragraphs:['Existing published content']}],successConditions:[],commitments:[]}};
const fetchMock=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>Response.json({ok:true,brief:publication,canRepublish:false}));
const navigate=vi.fn();
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.useFakeTimers();vi.setSystemTime(new Date(stamp));session.role='Owner';session.active=true;session.verification='AUTHENTICATED';session.permissions='ALL';session.properties=['8335835769864192'];fetchMock.mockClear();navigate.mockClear();vi.stubGlobal('fetch',fetchMock);const events=new EventTarget();Object.assign(events,{location:{assign:navigate},setInterval,clearInterval});vi.stubGlobal('window',events)});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals()});
async function mount(value=data()){await act(async()=>{renderer=create(<HouseGuestExperienceSnapshotProvider section={value.experience}><OverviewOperationalSurface data={value} source={{state:'CURRENT',value,latestAttempt:'SUCCESS'} as never} weather={{state:'UNAVAILABLE',value:null} as never}/></HouseGuestExperienceSnapshotProvider>)});}
const dateCard=()=>renderer!.root.findByProps({'aria-label':'Open Daily House Brief'});
const popups=()=>renderer!.root.findAllByProps({'aria-label':'Close Daily Brief'});
const open=async()=>act(async()=>dateCard().props.onClick());
describe('shared House / Staff date-card popup',()=>{
 it.each(['House','Staff'])('%s opens one retained brief in place using the confirmed operating date, not the calendar date',async()=>{const value=data();value.calendarDate='2026-11-04';await mount(value);await open();expect(navigate).not.toHaveBeenCalled();expect(popups()).toHaveLength(1);expect(fetchMock.mock.calls.map(c=>String(c[0]))).toContain('/api/operations/daily-brief/published?date=2026-11-03');expect(JSON.stringify(renderer!.toJSON())).toContain('Existing published content');await open();expect(popups()).toHaveLength(1)});
 it('supports Enter and Space activation without navigation',async()=>{await mount();for(const key of ['Enter',' ']){const preventDefault=vi.fn();await act(async()=>dateCard().props.onKeyDown({key,preventDefault}));expect(preventDefault).toHaveBeenCalledOnce();expect(popups()).toHaveLength(1);await act(async()=>popups()[0].props.onClick())}expect(navigate).not.toHaveBeenCalled()});
 it.each(['close','escape','backdrop'])('%s closes the existing modal without navigation and permits reopening',async(method)=>{await mount();await open();await act(async()=>{if(method==='close')popups()[0].props.onClick();else if(method==='escape'){const event=new Event('keydown');Object.assign(event,{key:'Escape'});window.dispatchEvent(event)}else{const backdrop=renderer!.root.findByProps({role:'presentation'});const target={};backdrop.props.onMouseDown({target,currentTarget:target})}});expect(popups()).toHaveLength(0);expect(navigate).not.toHaveBeenCalled();await open();expect(popups()).toHaveLength(1)});
 it('does not close when the modal content is clicked',async()=>{await mount();await open();const backdrop=renderer!.root.findByProps({role:'presentation'});await act(async()=>backdrop.props.onMouseDown({target:{},currentTarget:{}}));expect(popups()).toHaveLength(1)});
 it('does not offer a guessed operating-date popup',async()=>{const value=data();value.operatingDateConfirmed=false;await mount(value);expect(renderer!.root.findAllByProps({'aria-label':'Open Daily House Brief'})).toHaveLength(0);expect(fetchMock.mock.calls.map(c=>String(c[0])).some(x=>x.includes('daily-brief'))).toBe(false)});
 it('retains the existing Daily Brief capability boundary',async()=>{session.permissions=['STAFF_OVERVIEW_VIEW','HOUSE_WEATHER_VIEW'];await mount();expect(renderer!.root.findAllByProps({'aria-label':'Open Daily House Brief'})).toHaveLength(0);expect(fetchMock.mock.calls.map(c=>String(c[0])).some(x=>x.includes('daily-brief'))).toBe(false)});
 it.each(['property','verification','inactive'])('the reusable explicit-date modal still denies %s access',async(reason)=>{if(reason==='property')session.properties=['OTHER'];if(reason==='verification')session.verification='VERIFYING';if(reason==='inactive')session.active=false;await act(async()=>{renderer=create(<DailyBriefNarrative mode="modal" date={date} onClose={()=>{}}/>)});expect(JSON.stringify(renderer!.toJSON())).toContain('Daily Brief access is unavailable');expect(fetchMock).not.toHaveBeenCalled()});
 it('does not retain a second imperative date-card bridge in the application shell',()=>{const layout=readFileSync('src/app/layout.tsx','utf8');expect(layout).not.toContain('<DailyHouseBriefBridge/>');expect(readFileSync('src/app/operations/briefing/page.tsx','utf8')).toContain('<DailyBriefNarrative mode="page"/>')});
});
