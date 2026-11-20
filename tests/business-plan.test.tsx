import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import imported from '@/config/properties/apapacho-q4-plan-import.json';
import {businessPlanTasksForDate,canReadBusinessPlan,isBusinessPlanSnapshot,BUSINESS_PLAN_PROPERTY,type BusinessPlanSnapshot} from '@/domain/business-plan';
import {type AccessProfile} from '@/config/access/permissions';
const f=vi.hoisted(()=>({session:{} as any}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>f.session}));
import {BusinessPlanCard,BusinessPlanSummary} from '@/components/BusinessPlanCard';
const snapshot=imported as BusinessPlanSnapshot;
const owner={id:'synthetic-owner',role:'Owner',active:true};
const profile:AccessProfile={id:'synthetic',label:'Synthetic',mode:'USER',permissions:['HOUSE_OVERVIEW_VIEW'],properties:[BUSINESS_PLAN_PROPERTY]};
let view:ReactTestRenderer|undefined;
const text=()=>JSON.stringify(view?.toJSON());
beforeEach(()=>{f.session={user:owner,profile,verification:'AUTHENTICATED'};vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('React',React);vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,snapshot})));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
describe('source-derived dated plan import',()=>{
 it('retains 52 unique Apapacho tasks and 13 original property periods without fabricated assignments',()=>{expect(isBusinessPlanSnapshot(snapshot)).toBe(true);expect(snapshot.tasks).toHaveLength(52);expect(new Set(snapshot.tasks.map(t=>t.id)).size).toBe(52);expect(snapshot.periods).toHaveLength(13);expect(snapshot.tasks.every(t=>t.owner===null&&t.verifier===null&&t.status==='Not Started')).toBe(true);expect(snapshot.sources.weekly.version).toContain('v1.0');expect(snapshot.sources.threeWeekly.version).toContain('derived');});
 it.each([['2026-11-20',['Q4-088','Q4-089','Q4-090','Q4-091']],['2026-11-21',['Q4-088','Q4-089','Q4-090','Q4-091']],['2026-11-22',['Q4-099','Q4-100','Q4-101']],['2026-10-31',['Q4-051','Q4-052','Q4-053','Q4-054','Q4-055']],['2026-11-01',['Q4-065','Q4-066','Q4-067']]])('selects exact source window for %s', (date,ids)=>expect(businessPlanTasksForDate(snapshot,date)).toEqual(snapshot.tasks.filter(t=>ids.includes(t.id))));
 it.each([null,'2026-02-30','2027-01-01','not-a-date'])('does not substitute current date or invent tasks for %s',date=>expect(businessPlanTasksForDate(snapshot,date)).toEqual([]));
 it('rejects a different property import',()=>expect(isBusinessPlanSnapshot({...snapshot,propertyId:'other'})).toBe(false));
 it('renders compact roadmap and inline proof/impact with qualified status and source links',async()=>{await act(async()=>{view=create(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-20"/>)});expect(text()).toContain('management independence test 1');expect(text()).toContain('21 Nov 2026');expect(text()).toContain('Progress awaiting reconciliation');expect(text()).toContain('not zero');expect(text()).toContain('not recorded');expect(text()).toContain('Manual refresh');expect(text()).toContain('proof gate');expect(text()).toContain('+15%');expect(text()).toContain('+10%');const details=view!.root.findByType('details');expect(details.props.open).toBeUndefined();expect(details.findAllByType('span').some(node=>node.children.join('').includes('Q4-088'))).toBe(true);expect(text()).toContain('Scalability');expect(view!.root.findAllByType('a').every(a=>a.props.href.startsWith('https://studiomarsu'))).toBe(true);});
});
describe('Owner-only saved-read admission and identity isolation',()=>{
 it.each(['Reception','General Manager','Bar','Volunteer'])('does not render or request the plan for %s',async role=>{f.session.user={...owner,role};await act(async()=>{view=create(<BusinessPlanCard operatingDate="2026-11-20"/>)});expect(view!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();expect(canReadBusinessPlan(f.session.user,profile)).toBe(false);});
 it.each([{...owner,active:false},owner])('denies inactive or out-of-property readers',user=>expect(canReadBusinessPlan(user,{...profile,properties:['other']})).toBe(false));
 it('makes one saved endpoint read with no provider calls or timer polling',async()=>{const interval=vi.spyOn(globalThis,'setInterval');await act(async()=>{view=create(<BusinessPlanCard operatingDate="2026-11-20"/>)});expect(fetch).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledWith('/api/operations/business-plan',expect.objectContaining({cache:'no-store'}));expect(interval).not.toHaveBeenCalled();expect(text()).toContain('Q4-088');interval.mockRestore();});
 it('keeps failure truthful and retries only the saved import',async()=>{vi.mocked(fetch).mockResolvedValueOnce(Response.json({error:'unavailable'},{status:503}));await act(async()=>{view=create(<BusinessPlanCard operatingDate="2026-11-20"/>)});expect(text()).toContain('No progress is confirmed');await act(async()=>view!.root.findByType('button').props.onClick());expect(text()).toContain('Q4-088');expect(fetch).toHaveBeenCalledTimes(2);});
 it('does not leak an old Owner response into another account',async()=>{let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(resolve=>finish=resolve));await act(async()=>{view=create(<BusinessPlanCard operatingDate="2026-11-20"/>)});f.session.user={...owner,id:'synthetic-reception',role:'Reception'};await act(async()=>view!.update(<BusinessPlanCard operatingDate="2026-11-20"/>));await act(async()=>finish(Response.json({ok:true,snapshot})));expect(view!.toJSON()).toBeNull();expect(fetch).toHaveBeenCalledTimes(1);});
 it('hides the import during uncertain authentication without claiming fresh authority',async()=>{await act(async()=>{view=create(<BusinessPlanCard operatingDate="2026-11-20"/>)});f.session.verification='VERIFICATION_UNAVAILABLE';await act(async()=>view!.update(<BusinessPlanCard operatingDate="2026-11-20"/>));expect(view!.toJSON()).toBeNull();});
});

