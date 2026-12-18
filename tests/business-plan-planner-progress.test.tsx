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
 expect(progress.coverage).toEqual({expected:57,observed:57,complete:true});expect(progress.counts).toEqual({completed:31,overdue:5,undated:21,otherOpen:0});
 expect(progress.observedAt).toBe('2026-12-01T14:32:06.171Z');expect(progress.completedItems).toHaveLength(31);expect(progress.overdueItems.map(item=>item.finish)).toEqual(['2026-11-06','2026-11-20','2026-11-30','2026-11-30','2026-11-30']);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);
 expect(html).toContain('Planner-reported delivery');expect(html).toContain('Completed');expect(html).toContain('Overdue');expect(html).toContain('Finish date missing');expect(html).toContain('Manual snapshot');expect(html).toContain('1 Dec 2026, 08:32');
 expect(html).toContain('Room revenue YoY');expect(html).toContain('not collections, profit or attributable plan benefit');expect(html).not.toContain('data-plan-schedule="ON_TRACK"');expect(html).not.toContain('role="progressbar"');
 expect(JSON.stringify(snapshot)).toBe(before);expect(snapshot.tasks.every(task=>task.status==='Not Started')).toBe(true);expect(snapshot.sources).toEqual(imported.sources);expect(snapshot.review!.outcomes!.reviewedAt).toBe('2026-11-21T23:14:00Z');
});
it('keeps distinct Planner items with repeated titles and does not merge 57 items into the workbook’s 52 tasks',()=>{
 const progress=reviewedPlannerProgress(source())!;
 expect(progress.completedItems.filter(item=>item.title==='Launch the Front Desk to Bar guest-information handoff.').map(item=>item.finish)).toEqual(['2026-10-23','2026-11-06']);
 expect(source().tasks).toHaveLength(52);expect(progress.coverage.observed).toBe(57);
});
it('reports current task zeros and missing Planner dates without inventing overdue dates from the roadmap',()=>{
 const snapshot=source(),fixture=snapshot.review!.plannerProgress!;fixture.currentTasks.forEach(task=>{task.finish=null;task.title=task.title.replace(/ Add Tanya$/,'')});fixture.overdueItems=fixture.overdueItems.slice(0,2);fixture.counts.overdue=2;fixture.counts.undated=24;const review=businessPlanReview(snapshot,'2026-11-22'),progress=review.plannerProgress!;
 expect(progress.currentTasks).toHaveLength(3);expect(progress.currentTasks.every(task=>task.percentComplete===0&&task.finish===null)).toBe(true);
 expect(review.period?.end).toBe('2026-11-28');expect(progress.overdueItems.some(item=>progress.currentTasks.some(task=>task.title===item.title))).toBe(false);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);expect(html.match(/Planner reports 0% complete/g)).toHaveLength(3);expect(html).toContain('Roadmap due 28 Nov 2026');expect(html).toContain('Finish date not recorded in Planner');
});
it('retains the reported overdue dates and renamed task without pretending it is an exact workbook-title match',()=>{
 const snapshot=source(),progress=reviewedPlannerProgress(snapshot)!;
 expect(progress.currentTasks.every(task=>task.percentComplete===0&&task.finish==='2026-11-30')).toBe(true);
 expect(progress.currentTasks[1].title).toBe('Cover areas such as room readiness, maintenance, communication, bar, cash, supplies or guest conduct according to actual evidence. Add Tanya');
 expect(progress.currentTasks.every(task=>progress.overdueItems.some(item=>item.title===task.title&&item.finish===task.finish))).toBe(true);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);
 expect(html.match(/Planner reports 0% complete/g)).toHaveLength(2);expect(html.match(/Planner reports 0% complete · Finish 30 Nov 2026/g)).toHaveLength(2);expect(html).toContain('Add Tanya');expect(html).not.toContain('Finish date not recorded in Planner');
});
it.each(['partial','missing-row','bad-total','negative','missing-completion','bad-date'])('withholds an invalid %s reading rather than displaying trustworthy-looking zeros',scenario=>{
 const snapshot=source(),progress=snapshot.review!.plannerProgress!;
 if(scenario==='partial')progress.coverage.complete=false;if(scenario==='missing-row')progress.coverage.observed=56;if(scenario==='bad-total')progress.counts.completed=26;if(scenario==='negative')progress.counts.otherOpen=-1;if(scenario==='missing-completion')progress.completedItems.pop();if(scenario==='bad-date')progress.overdueItems[0].finish='invalid';
 expect(reviewedPlannerProgress(snapshot)).toBeNull();const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-11-22"/>);expect(html).not.toContain('aria-label="Planner reported progress"');expect(html).toContain('Awaiting confirmation');
});
it('retains the original observation clock across roadmap rollover and performs no reads or writes',()=>{
 const snapshot=source(),before=JSON.stringify(snapshot);const request=vi.fn(()=>{throw Error('No new network reads')});vi.stubGlobal('fetch',request);
 try{for(const date of ['2026-11-22','2026-11-29','2026-12-01']){const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate={date}/>);expect(html).toContain('2026-12-01T14:32:06.171Z');expect(html).toContain('Manual snapshot');expect(html).not.toContain('CURRENT Planner');}expect(request).not.toHaveBeenCalled();expect(JSON.stringify(snapshot)).toBe(before);}finally{vi.unstubAllGlobals()}
});
it('isolates returned review objects without mutating the original private Planner reading',()=>{
 const first=source();first.review!.plannerProgress!.counts.completed=0;first.review!.plannerProgress!.completedItems.splice(0);
 const next=source();expect(reviewedPlannerProgress(next)?.counts.completed).toBe(31);expect(next.review!.plannerProgress!.completedItems).toHaveLength(31);
});

it('keeps reference-only documents and board links out of the Owner response and rendered plan',()=>{
 const snapshot=source(),progress=snapshot.review!.plannerProgress!;
 for(const key of ['planner','scorecards','threeWeekly'] as const){
  expect(Object.keys(snapshot.sources[key]).sort()).toEqual(['modifiedAt','version']);
 }
 expect(progress).not.toHaveProperty('url');
 expect(progress).not.toHaveProperty('scope');
 const evidence=snapshot.review!.outcomes!.items.flatMap(item=>item.proof).filter(p=>p.source.startsWith('Scorecard'));
 expect(evidence).toHaveLength(3);
 const html=renderToStaticMarkup(<BusinessPlanSummary snapshot={snapshot} operatingDate="2026-12-16"/>);
 for(const proof of evidence){
  expect(proof).not.toHaveProperty('url');
  expect(html).toContain(proof.source);
 }
 for(const key of ['bp','weekly','strategy'] as const)expect(html).toContain(snapshot.sources[key].url);
 expect(html).not.toContain('Open owner intervention log');
 expect(html).toContain('The saved review covered 57 items');
 expect(html).not.toMatch(/Open Planner|Check the current board|Review original tasks in OneDrive/);
});
