import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {overviewRoomMap} from '@/domain/overview-room-map';
const m=vi.hoisted(()=>({data:null as unknown,id:'synthetic',permissions:['STAFF_OVERVIEW_VIEW','HOUSE_MAP_VIEW'],properties:['8335835769864192']}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:m.id,role:'Reception',active:true},verification:'AUTHENTICATED',profile:{id:m.id,permissions:m.permissions,properties:m.properties}})}));
vi.mock('@/lib/use-overview-source',()=>({OVERVIEW_OPERATIONAL_REFRESH_MS:60000,useOverviewSource:({key}:{key:string})=>({state:'CURRENT',value:key.startsWith('overview-operational')?m.data:null,latestAttempt:'SUCCESS'})}));
import {OverviewOperationalSurface,useOperationalOverview} from '@/components/OverviewOperationalSurface';
let view:ReactTestRenderer|undefined;const at='2026-11-04T08:30:00Z';
function Probe(){const {source,weather}=useOperationalOverview('staff');return <OverviewOperationalSurface data={source.value??undefined} source={source} weather={weather}/>}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(at));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{addEventListener:vi.fn(),removeEventListener:vi.fn()});vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No reads permitted')}));m.id='synthetic';m.permissions=['STAFF_OVERVIEW_VIEW','HOUSE_MAP_VIEW'];m.properties=['8335835769864192'];const d=overviewOperationalFixture({date:'2026-11-03',asOf:at});d.calendarDate='2026-11-04';d.map={state:'CURRENT',asOf:at,source:'Synthetic current physical source, dated work unavailable',date:'2026-11-04',data:overviewRoomMap({housekeeping:[{roomID:'syn-2',roomName:'2 - bed 1',roomOccupied:true,roomCondition:'clean',roomBlocked:false}]},[],{},{},new Set(),{verifiedOnly:true,readinessAvailable:false})};m.data=d;});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals()});
const tile=()=>view!.root.findAll(n=>n.props['data-room-id']==='room-2')[0];
describe('shared House/Staff map presentation lifetime',()=>{
 it('expires physical evidence locally when condition access supplies no expiry timer and adds no reads',async()=>{await act(async()=>{view=create(<Probe/>)});expect(tile().props.title).toContain('1/1 occupied');await act(async()=>{await vi.advanceTimersByTimeAsync(900001)});expect(tile().props.title).toContain('occupancy unknown');expect(view!.root.findAll(n=>Boolean(n.props['data-room-id']))).toHaveLength(27);expect(JSON.stringify(view!.toJSON())).toContain('UNAVAILABLE');expect(fetch).not.toHaveBeenCalled()});
 it('denies the map immediately after property or capability loss',async()=>{await act(async()=>{view=create(<Probe/>)});m.properties=['OTHER'];await act(async()=>view!.update(<Probe/>));expect(view!.root.findAll(n=>Boolean(n.props['data-room-id']))).toHaveLength(0);m.properties=['8335835769864192'];m.permissions=['STAFF_OVERVIEW_VIEW'];await act(async()=>view!.update(<Probe/>));expect(view!.root.findAll(n=>Boolean(n.props['data-room-id']))).toHaveLength(0)});
 it('does not display another property payload and recovers on the next authorized model',async()=>{const d=m.data as ReturnType<typeof overviewOperationalFixture>;d.propertyId='OTHER';await act(async()=>{view=create(<Probe/>)});expect(tile().props.title).toContain('occupancy unknown');d.propertyId='8335835769864192';m.data={...d};await act(async()=>view!.update(<Probe/>));expect(tile().props.title).toContain('1/1 occupied')});
});
