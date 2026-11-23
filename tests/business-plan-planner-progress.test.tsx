import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({})}));
import imported from '@/config/properties/apapacho-q4-plan-import.json';
import {withBusinessPlanReview} from '@/server/business-plan-review';
import {reviewedPlannerProgress,businessPlanReview,type BusinessPlanSnapshot} from '@/domain/business-plan';
import {BusinessPlanSummary} from '@/components/BusinessPlanCard';
const source=()=>withBusinessPlanReview(structuredClone(imported) as BusinessPlanSnapshot);
it('shows the complete dated live-board reading separately from unchanged workbook and business evidence',()=>{
 const snapshot=source(),before=JSON.stringify(snapshot),progress=reviewedPlannerProgress(snapshot)!;
 expect(progress.coverage).toEqual({expected:57,observed:57,complete:true});expect(progress.counts).toEqual({completed:27,overdue:2,undated:28,otherOpen:0});
 expect(progress.observedAt).toBe('2026-11-23T13:45:53.541Z');expect(progress.completedItems).toHaveLength(27);expect(progress.overdueItems.map(item=>item.finish)).toEqual(['2026-11-06','2026-11-20']);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);
 expect(html).toContain('Planner-reported delivery');expect(html).toContain('Completed');expect(html).toContain('Overdue');expect(html).toContain('Finish date missing');expect(html).toContain('Manual snapshot');expect(html).toContain('23 Nov 2026, 07:45');
 expect(html).toContain('Room revenue YoY');expect(html).toContain('not collections, profit or attributable plan benefit');expect(html).not.toContain('data-plan-schedule="ON_TRACK"');expect(html).not.toContain('role="progressbar"');
 expect(JSON.stringify(snapshot)).toBe(before);expect(snapshot.tasks.every(task=>task.status==='Not Started')).toBe(true);expect(snapshot.sources).toEqual(imported.sources);
});
it('keeps distinct Planner items with repeated titles and does not merge 57 items into the workbook’s 52 tasks',()=>{
 const progress=reviewedPlannerProgress(source())!;
 expect(progress.completedItems.filter(item=>item.title==='Launch the Front Desk to Bar guest-information handoff.').map(item=>item.finish)).toEqual(['2026-10-23','2026-11-06']);
 expect(source().tasks).toHaveLength(52);expect(progress.coverage.observed).toBe(57);
});
it('reports current task zeros and missing Planner dates without inventing overdue dates from the roadmap',()=>{
 const snapshot=source(),review=businessPlanReview(snapshot,'2026-11-22'),progress=review.plannerProgress!;
 expect(progress.currentTasks).toHaveLength(3);expect(progress.currentTasks.every(task=>task.percentComplete===0&&task.finish===null)).toBe(true);
 expect(review.period?.end).toBe('2026-11-28');expect(progress.overdueItems.some(item=>progress.currentTasks.some(task=>task.title===item.title))).toBe(false);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);expect(html.match(/Planner reports 0% complete/g)).toHaveLength(3);expect(html).toContain('Roadmap due 28 Nov 2026');expect(html).toContain('Finish date not recorded in Planner');
});
it.each(['partial','missing-row','bad-total','negative','missing-completion','bad-date'])('withholds an invalid %s reading rather than displaying trustworthy-looking zeros',scenario=>{
 const snapshot=source(),progress=snapshot.review!.plannerProgress!;
 if(scenario==='partial')progress.coverage.complete=false;if(scenario==='missing-row')progress.coverage.observed=56;if(scenario==='bad-total')progress.counts.completed=26;if(scenario==='negative')progress.counts.otherOpen=-1;if(scenario==='missing-completion')progress.completedItems.pop();if(scenario==='bad-date')progress.overdueItems[0].finish='invalid';
 expect(reviewedPlannerProgress(snapshot)).toBeNull();const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);expect(html).not.toContain('aria-label="Planner reported progress"');expect(html).toContain('Awaiting confirmation');
});
it('retains the original observation clock across roadmap rollover and performs no reads or writes',()=>{
 const snapshot=source(),before=JSON.stringify(snapshot);const request=vi.fn(()=>{throw Error('No new network reads')});vi.stubGlobal('fetch',request);
 try{for(const date of ['2026-11-22','2026-11-29']){const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate={date}/>);expect(html).toContain('2026-11-23T13:45:53.541Z');expect(html).toContain('Manual snapshot');expect(html).not.toContain('CURRENT Planner');}expect(request).not.toHaveBeenCalled();expect(JSON.stringify(snapshot)).toBe(before);}finally{vi.unstubAllGlobals()}
});
it('isolates returned review objects without mutating the original private Planner reading',()=>{
 const first=source();first.review!.plannerProgress!.counts.completed=0;first.review!.plannerProgress!.completedItems.splice(0);
 const next=source();expect(reviewedPlannerProgress(next)?.counts.completed).toBe(27);expect(next.review!.plannerProgress!.completedItems).toHaveLength(27);
});
