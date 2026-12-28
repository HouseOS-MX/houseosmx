import React from 'react';import {act,create,type ReactTestRenderer} from 'react-test-renderer';import{afterEach,beforeEach,expect,it,vi}from'vitest';
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-11-12',eventPreflight:{}},addAudit:vi.fn()})}));
const access=vi.hoisted(()=>({profile:{permissions:'ALL',properties:['8335835769864192']}}));vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));vi.mock('next/navigation',()=>({useRouter:()=>({push:vi.fn()})}));vi.mock('@/components/BarMusicSense',()=>({default:()=>null}));
import BarPage from '@/app/operations/bar/page';
const asOf='2026-11-12T18:00:00Z';const inventory={ok:true,asOf,freshness:'STALE',trust:{status:'BASELINE_REQUIRED',message:'Physical count required.'},summary:{counted:0,supplies:4,negativeStock:1},items:[{uuid:'one',name:'Lager',category:'beer',lastCountDate:null,status:'BELOW_MIN'}],minAlarms:{available:false,asOf,active:[{id:'alarm',name:'Lager',current:-2,minimum:4,unit:'bottle',lastConfirmedAt:asOf}]}};
let tree:ReactTestRenderer;const text=(n:any):string=>typeof n==='string'?n:n?(n.children||[]).map(text).join(''):'';
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);vi.stubGlobal("window",{setInterval,clearInterval});vi.stubGlobal('fetch',vi.fn(async(input:string)=>Response.json(input.endsWith('/inventory')?inventory:input.endsWith('/today')?{ok:true,asOf,date:'2026-11-12',freshness:'LIVE',summary:{revenue:5000,grossSales:5500,discounts:500,finishedOrders:20,customers:20,itemsSold:30,averageOrder:250},hourly:[],topItems:[],coverage:{ordersFetched:20,itemsFetched:30,truncated:false}}:{ok:false,error:'Week unavailable'})));});afterEach(async()=>{if(tree)await act(async()=>tree.unmount());vi.useRealTimers();vi.unstubAllGlobals()});
const mount=async()=>{await act(async()=>{tree=create(<BarPage/>)});return tree.root};
it('removes only the redundant manager panel and preserves net/gross/discount amounts',async()=>{const root=await mount(),copy=text(tree.toJSON());expect(copy).not.toContain('Bar Manager lens');expect(copy).toContain('MX$5,000');expect(copy).toContain('MX$500');expect(copy).toContain('gross MX$5,500');expect(root.findAllByType('h3').map(h=>text(h))).toContain('Guest activity');});
it('retains a negative current count, exact MIN and shortage in one concise table and one inventory action',async()=>{const root=await mount(),table=root.findByType('table');expect(text(table)).toContain('Lager-2 bottle4 bottle6 bottle');expect(text(tree.toJSON())).toContain('BASELINE REQUIRED');expect(text(tree.toJSON())).toContain('MIN assessment unavailable or last confirmed');expect(root.findAllByType('button').filter(b=>text(b)==='Open Live Inventory')).toHaveLength(1);});
it('keeps all closing guidance collapsed with no completion controls',async()=>{const root=await mount(),closing=root.findAllByType('details').find(d=>text(d).includes('Closing checklist / reference'))!;expect(closing.props.open).toBeUndefined();for(const label of ['LAST CALL','POS','INVENTORY','CLEAN','DAMAGE','BASELINE','not claims'])expect(text(closing)).toContain(label);expect(closing.findAllByType('input')).toHaveLength(0);expect(closing.findAllByType('button')).toHaveLength(0);});
it('keeps both game destinations governed by the existing access check and explains shared history in Details',async()=>{const root=await mount();expect(root.findAllByType('button').some(b=>text(b)==='Open Drink Counter')).toBe(true);expect(root.findAllByType('button').some(b=>text(b)==='Management activity report')).toBe(true);expect(text(root)).toContain('Existing device-only history is not imported');access.profile.permissions=[] as any;await act(async()=>tree.update(<BarPage/>));expect(root.findAllByType('button').some(b=>text(b)==='Management activity report')).toBe(false);access.profile.permissions='ALL';});
it('shows seven dated tracks with daily goals, a real zero and missing days kept separate',async()=>{
 const original=globalThis.fetch;
 const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day,i)=>({
  day,date:'2026-11-'+(9+i).toString().padStart(2,'0'),status:i>3?'FUTURE':i===3?'LIVE':i===1?'UNAVAILABLE':'COMPLETE',
  revenue:[20000,null,0,5000,null,null,null][i],orders:i===2?0:20,itemsSold:30,previousRevenue:i===0?10000:null,previousVsPct:i===0?100:null
 }));
 vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>url.endsWith('/week')?Promise.resolve(Response.json({
  ok:true,asOf,freshness:'PARTIAL',week:{monday:days[0].date,sunday:days[6].date,weekNumber:46},days,
  summary:{revenue:null,closedDays:3,closedDaysAvailable:2}
 })):original(url,init));
 const root=await mount();
 const rows=root.findAll(n=>!!n.props['data-bar-day']);
 expect(rows).toHaveLength(7);
 for(const row of rows)expect(text(row)).toContain('MX$17,000');
 const bars=root.findAllByProps({role:'progressbar'});
 expect(bars.map(b=>b.props['aria-valuenow'])).toEqual([100,0,5000/170]);
 expect(bars[0].props['aria-valuetext']).toContain('117.6%');
 expect(text(rows[0])).toContain('MX$10,000');
 expect(text(rows[1])).toContain('Unavailable');
 expect(text(rows[2])).toContain('MX$0');
 expect(text(rows[6])).toContain('Upcoming');
 expect(text(tree.toJSON()).split('MX$5,000')).toHaveLength(2);
});
