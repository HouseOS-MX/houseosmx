import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import type {Permission} from '@/config/access/permissions';
const f=vi.hoisted(()=>({permissions:[] as Permission[]|'ALL',subscribe:vi.fn((..._args:unknown[])=>vi.fn())}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-reader',role:'Reception',userCode:'83'},verification:'AUTHENTICATED',profile:{id:'synthetic-profile',label:'Synthetic',mode:'USER',permissions:f.permissions,properties:['8335835769864192']}})}));
vi.mock('@/lib/housekeeping-notifications',()=>({subscribeHousekeepingChanges:(...args:any[])=>f.subscribe(...args)}));
vi.mock('@/lib/use-overview-source',()=>({useOverviewSource:()=>({state:'CURRENT',loading:false,refresh:()=>{},value:{ok:true,current:true,propertyId:'8335835769864192',date:'2026-12-02',asOf:'2026-12-02T18:00:00Z',rooms:[],units:[],workRevision:5}})}));
vi.mock('@/lib/use-turnover-training-clock',()=>({useTurnoverTrainingClock:()=>Date.parse('2026-12-02T18:00:00Z')}));
import {useTurnoverRoomMap} from '@/lib/use-turnover-room-map';
let renderer:ReactTestRenderer|undefined;
function Probe(){useTurnoverRoomMap();return null}
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.subscribe.mockClear()});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
it.each([
 {permissions:['HOUSE_MAP_VIEW'],allowed:false},
 {permissions:['FRONT_DESK_VIEW','BED_READY_REJECT'],allowed:false},
 {permissions:['HOUSE_MAP_VIEW','BED_READY_VERIFY'],allowed:false},
 {permissions:['FRONT_DESK_VIEW','BED_READY_VERIFY'],allowed:true},
 {permissions:['HOUSE_MAP_VIEW','HOUSEKEEPING_VIEW'],allowed:true},
 {permissions:'ALL',allowed:true},
])('the actual map caller subscribes only with existing work-read eligibility %#',async({permissions,allowed})=>{f.permissions=permissions as typeof f.permissions;await act(async()=>{renderer=create(<Probe/>)});expect(f.subscribe.mock.calls.length).toBe(allowed?1:0)});
