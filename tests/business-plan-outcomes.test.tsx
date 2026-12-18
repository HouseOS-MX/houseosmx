import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({})}));
import imported from '@/config/properties/apapacho-q4-plan-import.json';
import {withBusinessPlanReview} from '@/server/business-plan-review';
import {BusinessPlanSummary} from '@/components/BusinessPlanCard';
import {businessPlanReview,type BusinessPlanSnapshot} from '@/domain/business-plan';
const source=()=>withBusinessPlanReview(structuredClone(imported) as BusinessPlanSnapshot);
let view:ReactTestRenderer|undefined;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No new reads allowed')}))});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
const mount=async(snapshot=source(),date:string|null='2026-11-21')=>act(async()=>{view=create(<BusinessPlanSummary snapshot={snapshot} operatingDate={date}/>)});
const panel=()=>view!.root.findByProps({'aria-label':'Five Q4 outcomes'});
const text=()=>JSON.stringify(view!.toJSON());

it('replaces vague capital progress with five real outcome rows, each with a period and responsible next action',async()=>{
 const snapshot=source();await mount(snapshot);expect(panel().findAllByType('h3').map(n=>n.children.join(''))).toEqual(['Financial & Commercial','Guest & Product','Operational Reliability','Management Independence','Organizational Learning']);
 for(const item of snapshot.review!.outcomes!.items){expect(text()).toContain(item.period);expect(text()).toContain(item.result);expect(text()).toContain(item.responsibility);expect(text()).toContain(item.nextAction)}
 expect(text()).not.toContain('Not yet measured');expect(panel().findAllByProps({role:'progressbar'})).toHaveLength(0);
});
it('distinguishes financial periods, revenue bases, provisional profit and unresolved targets',async()=>{
 await mount();const outcome=source().review!.outcomes!.items[0],proof=outcome.proof.map(p=>p.text).join(' ');
 expect(outcome.period).toBe('1–20 Nov 2026 vs 2025');expect(outcome.result).toContain('+31.9% YoY');expect(outcome.result).toContain('MX$1.08m');expect(proof).toContain('1,076,877.29');expect(proof).toContain('816,542.14');expect(proof).toContain('20 daily rows');expect(proof).toContain('not collections, profit or attributable plan benefit');expect(proof).toContain('including tax and excluding tips');expect(proof).toContain('PROVISIONAL');expect(proof).toContain('+15%');expect(proof).toContain('OPEN');expect(proof).toContain('+10%');expect(outcome.proof[0].asOf).toBe('2026-11-21T13:05:00Z');
});
it('makes dated evidence scannable without turning real results into an on-schedule assessment',async()=>{
 const snapshot=source();snapshot.tasks.forEach(task=>task.status='Completed');await mount(snapshot,'2026-11-22');
 const groups=panel().findAllByProps({role:'group'});
 expect(groups.map(group=>group.props['aria-label'])).toEqual(snapshot.review!.outcomes!.items.map(item=>item.result));
 expect(groups.map(group=>group.props['data-evidence-kind'])).toEqual(['MEASURED','RECORDED','RECORDED','MILESTONE','RECORDED']);
 expect(groups.map(group=>group.findByType('strong').children.join(''))).toEqual(['+31.9%','16 · 30','7 / 7','Started','Saved']);
 for(const group of groups)expect(group.findByType('p').props['aria-hidden']).toBe('true');
 expect(businessPlanReview(snapshot,'2026-11-22').schedule.state).toBe('AWAITING_CONFIRMATION');expect(view!.root.findByProps({'aria-label':'Planner reported progress'})).toBeDefined();
 expect(text()).toContain('Dated evidence · not this week’s delivery rating');expect(text()).not.toContain('46 participants');
 expect(view!.root.findAllByProps({role:'progressbar'})).toHaveLength(0);expect(fetch).not.toHaveBeenCalled();
});
it('retains the original result presentation when saved evidence has no visual metadata',async()=>{
 const snapshot=source();snapshot.review!.outcomes!.items.forEach(item=>delete item.signal);delete snapshot.review!.plannerProgress;await mount(snapshot);
 expect(panel().findAllByProps({role:'group'})).toHaveLength(0);for(const item of snapshot.review!.outcomes!.items)expect(text()).toContain(item.result);
 expect(text()).not.toContain('Measured result');expect(text()).toContain('Awaiting confirmation');expect(fetch).not.toHaveBeenCalled();
});
it('does not equate publication, manual participation or policy with adoption and completed acceptance',async()=>{
 await mount();const items=source().review!.outcomes!.items;
 expect(items[1].result).toContain('16; Karaoke 30 recorded participants');expect(items[1].proof[0].text).toContain('no debrief saved');expect(items[1].proof[0].text).toContain('VERIFIED_MANUAL');expect(items[1].proof[1].text).toContain('10/67');
 expect(items[2].result).toContain('use not verified');expect(items[2].proof[0].text).toContain('not evidence that management reviewed and acted');expect(items[2].proof[2].text).toContain('DEVELOPMENT');
 expect(items[3].proof[0].text).toContain('APPROVED–CLOSED');expect(items[3].proof[2].text).toContain('No complete, comparable');expect(items[4].proof[1].text).toContain('Different grains and contradictory claims are preserved');
 expect(items[3].signal?.label).toContain('4 avoidable interventions');
 expect(items[3].proof.find(p=>p.source==='Open owner intervention log')?.url).toContain('3ACD1F90-7C71-4D02-A84E-6383E2F62D26');
});
it('separates governing-document clocks from later saved observations and accounting results',()=>{
 const items=source().review!.outcomes!.items;
 expect(items[2].proof[1].asOf).toBe('2026-10-07T22:24:35Z');expect(items[2].proof[1].text).not.toContain('DEVELOPMENT');expect(items[2].proof[2].asOf).toBe('2026-11-21T23:14:00Z');expect(items[2].proof[2].text).toContain('observation time, not the mode-change time');
 expect(items[3].proof[0].text).not.toContain('Tanya');expect(items[3].proof[1].asOf).toBe('2026-11-06T21:40:36Z');expect(items[3].proof[2].text).toContain('review time');
 expect(items[0].proof[1].text).not.toContain('PROVISIONAL');expect(items[0].proof[2].asOf).toBe('2026-11-13T21:28:00.428Z');expect(items[0].proof[2].text).toContain('PROVISIONAL');
});
it('keeps outcome proof hidden until requested and opens exactly the selected evidence panel',async()=>{
 await mount();const p=panel(),buttons=p.findAllByType('button');expect(buttons).toHaveLength(5);
 for(const b of buttons)expect(p.findByProps({id:b.props['aria-controls']}).props.hidden).toBe(true);
 await act(async()=>buttons[0].props.onClick());expect(buttons[0].props['aria-expanded']).toBe(true);const proof=p.findByProps({id:buttons[0].props['aria-controls']});expect(proof.props.hidden).toBe(false);expect(proof.findAllByType('time')[0].props.dateTime).toBe('2026-11-21T13:05:00Z');
 await act(async()=>buttons[3].props.onClick());expect(proof.props.hidden).toBe(true);expect(buttons[3].props['aria-expanded']).toBe(true);await act(async()=>buttons[3].props.onClick());expect(buttons.every(b=>b.props['aria-expanded']===false)).toBe(true);expect(fetch).not.toHaveBeenCalled();
});
it('reopens with identical dated results and original clocks, never deriving gains from task status',async()=>{
 const snapshot=source(),evidence=JSON.stringify(snapshot.review!.outcomes);snapshot.tasks.forEach(t=>t.status='Completed');await mount(snapshot);const before=panel().findAllByType('p').map(n=>n.children.join(''));
 await act(async()=>view!.unmount());view=undefined;await mount(snapshot);expect(panel().findAllByType('p').map(n=>n.children.join(''))).toEqual(before);expect(JSON.stringify(snapshot.review!.outcomes)).toBe(evidence);expect(fetch).not.toHaveBeenCalled();
});
it('advances the weekly roadmap while keeping all five Q4 results and their historical periods unchanged',async()=>{
 const snapshot=source(),before=JSON.stringify(snapshot),first=businessPlanReview(snapshot,'2026-11-21');await mount(snapshot,'2026-11-22');const next=businessPlanReview(snapshot,'2026-11-22');
 expect(next.outcomes).toBe(first.outcomes);expect(next.period?.start).toBe('2026-11-22');expect(next.commitments.map(t=>t.id)).toEqual(['Q4-099','Q4-100','Q4-101']);expect(next.outcome).toBe('Reduce repeat failures with operating controls');expect(next.managementAction).toContain('Management and functional owners');expect(next.managementAction).not.toContain('Deanna');
 const html=text();expect(html).not.toContain('Managers handle routine issues independently');expect(html).toContain('1–20 Nov 2026 vs 2025');expect(panel().findAllByType('h3')).toHaveLength(5);expect(JSON.stringify(snapshot)).toBe(before);
});
it.each([null,'2027-01-01'])('keeps dated Q4 proof available without inventing a current week for %s',async date=>{
 await mount(source(),date);expect(panel().findAllByType('h3')).toHaveLength(5);expect(businessPlanReview(source(),date).period).toBeUndefined();expect(text()).toContain(date?'No commitments cover this date':'House operating date unavailable');expect(fetch).not.toHaveBeenCalled();
});
it('preserves original task/source records and denies attaching Apapacho review evidence to another property',()=>{
 const before=JSON.stringify(imported),reviewed=withBusinessPlanReview(imported as BusinessPlanSnapshot);expect(reviewed.tasks).toBe(imported.tasks);expect(reviewed.sources).toBe(imported.sources);expect(JSON.stringify(imported)).toBe(before);expect(withBusinessPlanReview({...imported,propertyId:'other'} as BusinessPlanSnapshot).review).toBeUndefined();
});
