import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {PurchasingFact} from '@/domain/bar-alcohol-purchasing';
const f=vi.hoisted(()=>({week:null as any,archive:new Map<string,any>(),provider:vi.fn(),write:vi.fn(),failure:false}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:async()=>true}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:async()=>new Map()}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsReporting:f.provider}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>({state:f.week}),saveSharedDocument:f.write}));
vi.mock('@/server/parrot-today-fast',()=>({getFastParrotTodaySnapshot:f.provider,getRetainedParrotDaySnapshot:f.provider}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:async(start:string,end:string)=>new Map([...f.archive].filter(([date])=>date>=start&&date<=end))}));
import {getOverviewFinancialPulse} from '@/server/overview-financial-pulse';
import {BarAlcoholDynamicCost,salesFactFromOverview} from '@/components/BarAlcoholDynamicCost';
let renderer:ReactTestRenderer|undefined,requests:string[],poll:()=>Promise<void>;
const purchases:PurchasingFact={source:'HOUSE_OS_PURCHASES',amount:1200,period:'2026-11',status:'PARTIAL',reason:'Synthetic recorded totals only; completeness is not certified.'};
const render=(fact=purchases)=><BarAlcoholDynamicCost items={[]} thresholds={[]} freshness="LIVE" truncated={false} purchases={fact}/>;
const ratio=()=>renderer!.root.findAllByType('div').find(node=>node.findAllByType('span').some(child=>child.children.join('')==='Recorded purchases / Bar sales')&&node.findAllByType('b').length===1)!.findByType('b').children.join('');
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime('2026-11-12T20:00:00Z');vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:(callback:()=>Promise<void>,ms:number)=>{expect(ms).toBe(60000);poll=callback;return 1},clearInterval:()=>{}});
 f.archive.clear();for(let day=1;day<12;day++)f.archive.set(`2026-11-${String(day).padStart(2,'0')}`,{revenue:500});
 f.week={ok:true,source:'parrot',schemaVersion:4,asOf:'2026-11-12T19:59:45Z',week:{monday:'2026-11-09',sunday:'2026-11-15'},days:[{date:'2026-11-12',status:'LIVE',sourceState:'LIVE',revenue:500,orders:1,previousRevenue:null}],summary:{revenue:500,grossSales:500,discounts:0,orders:1,elapsedDays:4,availableElapsedDays:4,samePointLastWeekRevenue:null},freshness:'LIVE',coverage:{truncated:false},paceModel:null};
 f.provider.mockReset().mockImplementation(()=>{throw Error('Provider reads prohibited')});f.write.mockReset().mockImplementation(()=>{throw Error('Source writes prohibited')});f.failure=false;requests=[];
 vi.stubGlobal('fetch',async(url:string)=>{requests.push(url);if(f.failure)return Response.json({ok:false,error:'Synthetic unavailable'},{status:503});const params=new URL(url,'https://synthetic.invalid').searchParams;return Response.json(await getOverviewFinancialPulse({} as any,{section:'bar',retainedOnly:params.get('view')==='retained'}))});
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;expect(f.provider).not.toHaveBeenCalled();expect(f.write).not.toHaveBeenCalled();vi.unstubAllGlobals();vi.useRealTimers()});

it('automatically divides recorded manual totals by complete fresh saved MTD and survives reopening',async()=>{
 await act(async()=>{renderer=create(render())});expect(ratio()).toBe('20%');
 expect(requests).toEqual(expect.arrayContaining(['/api/bar/replenishment?view=week','/api/operations/overview-financial-pulse?section=bar']));
 await act(async()=>renderer!.update(render({...purchases,amount:1800})));expect(ratio()).toBe('30%');expect(requests).toHaveLength(2);
 await act(async()=>poll());expect(ratio()).toBe('30%');
 await act(async()=>renderer!.unmount());renderer=undefined;await act(async()=>{renderer=create(render({...purchases,amount:1800}))});expect(ratio()).toBe('30%');
 expect(JSON.stringify(renderer!.toJSON())).toContain('Recorded purchases only; denominator requires complete month-to-date sales');
});
it('keeps the retained-only preview qualified while the normal saved reader can establish a complete month',async()=>{
 const preview=(await getOverviewFinancialPulse({} as any,{section:'bar',retainedOnly:true})).bar.periods.find(period=>period.key==='MONTH')!;
 const current=(await getOverviewFinancialPulse({} as any,{section:'bar'})).bar.periods.find(period=>period.key==='MONTH')!;
 expect(preview).toMatchObject({amount:6000,state:'STALE',coverage:{available:12,required:12}});expect(salesFactFromOverview(preview,'2026-11').status).toBe('PARTIAL');
 expect(current).toMatchObject({amount:6000,state:'LIVE',coverage:{available:12,required:12}});
});
it('does not certify an expired saved week even if its retained day still says LIVE',async()=>{
 f.week.asOf='2026-11-12T19:54:00Z';
 const current=(await getOverviewFinancialPulse({} as any,{section:'bar'})).bar.periods.find(period=>period.key==='MONTH')!;
 expect(current).toMatchObject({amount:6000,state:'STALE'});expect(salesFactFromOverview(current,'2026-11').status).toBe('PARTIAL');
 await act(async()=>{renderer=create(render())});expect(ratio()).toBe('Unavailable');
});
it.each([['2026-11-12T19:55:00Z','20%'],['2026-11-12T19:54:59.999Z','Unavailable']])('preserves the existing five-minute source boundary at %s',async(asOf,expected)=>{
 f.week.asOf=asOf;await act(async()=>{renderer=create(render())});expect(ratio()).toBe(expected);
});
it('keeps a complete fresh month independent of a partial weekly comparison',async()=>{
 f.week.freshness='PARTIAL';await act(async()=>{renderer=create(render())});expect(ratio()).toBe('20%');
});
it.each(['missing day','zero sales','wrong purchase month','unavailable source'] as const)('preserves unavailable percentage for %s',async reason=>{
 let fact=purchases;if(reason==='missing day')f.archive.delete('2026-11-03');if(reason==='zero sales'){for(const value of f.archive.values())value.revenue=0;f.week.days[0].revenue=0}if(reason==='wrong purchase month')fact={...purchases,period:'2026-10'};if(reason==='unavailable source')f.failure=true;
 await act(async()=>{renderer=create(render(fact))});expect(ratio()).toBe('Unavailable');
});
