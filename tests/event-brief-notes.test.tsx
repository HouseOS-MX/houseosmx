import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {EMPTY_EVENT_DEBRIEF} from '@/domain/event-debrief';
import {eventDebriefComplete} from '@/domain/event-closeout';
import {reviewEventResultsDraft,resolveEventResultsConflict,acknowledgeEventResultsSave} from '@/domain/event-results-draft';
import type {EventPlan} from '@/domain/tools';
const base:EventPlan={id:'synthetic-notes-plan',eventId:'synthetic-notes-event',status:'PUBLISHED',intention:'Unchanged',guestPromise:'Unchanged',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Planning notes remain separate',debrief:{...EMPTY_EVENT_DEBRIEF}};
const withNotes=(notes:string):EventPlan=>({...base,debrief:{...base.debrief!,notes}});
describe('optional occurrence debrief Notes',()=>{
 it('opens a legacy brief with one blank optional Notes input after all four reflection questions',()=>{
  const html=renderToStaticMarkup(<EventResultsPanel plan={base} eventType="EVENT" editable debriefEditable/>);
  expect(html).toContain('<textarea aria-label="Notes"></textarea>');expect(html).not.toMatch(/<textarea[^>]*aria-label="Notes"[^>]*required/);
  for(const label of ['What worked?','What needs improvement?','What surprised us?','What should change next time?'])expect(html.indexOf('aria-label="Notes"')).toBeGreaterThan(html.indexOf(`aria-label="${label}"`));
  expect(base.debrief).not.toHaveProperty('notes');
 });
 it('renders saved free text read-only without interpreting markup',()=>{
  const html=renderToStaticMarkup(<EventResultsPanel plan={withNotes('Line one\n<plain text> & two')} eventType="EVENT" editable={false} debriefEditable={false}/>);
  expect(html).toContain('Line one\n&lt;plain text&gt; &amp; two');expect(html).toContain('white-space:pre-wrap');expect(html).not.toContain('aria-label="Notes"');
 });
 it('keeps Notes optional for closeout and does not let Notes alone complete the four questions',()=>{
  const complete={worked:'a',improve:'b',surprised:'c',nextChange:'d',improvementOwner:'e',standardRevision:''};
  expect(eventDebriefComplete(complete)).toBe(true);expect(eventDebriefComplete({...complete,notes:''})).toBe(true);expect(eventDebriefComplete({...complete,notes:'Extra'})).toBe(true);expect(eventDebriefComplete({...EMPTY_EVENT_DEBRIEF,notes:'Extra only'})).toBe(false);
 });
 it('merges disjoint Notes edits against a legacy blank without fabricating a conflict',()=>{
  const local=withNotes('Local Notes'),incoming={...base,debrief:{...base.debrief!,worked:'Other operator',notes:''}},before=structuredClone(incoming);
  const review=reviewEventResultsDraft({baseline:base,draft:local,conflict:true},incoming);
  expect(review.conflict).toBe(false);expect(review.draft.debrief).toMatchObject({worked:'Other operator',notes:'Local Notes'});expect(incoming).toEqual(before);
  const noNotes=reviewEventResultsDraft({baseline:base,draft:{...base,debrief:{...base.debrief!,worked:'Local'}},conflict:true},base);expect(noNotes.draft.debrief).not.toHaveProperty('notes');
 });
 it('requires an explicit choice for competing Notes and retains both values',()=>{
  const review=reviewEventResultsDraft({baseline:base,draft:withNotes('Local Notes'),conflict:true},withNotes('Other Notes'));
  expect(review.conflicts).toEqual([{key:'debrief.notes',label:'Notes',local:'Local Notes',saved:'Other Notes',allowLocal:true}]);
  expect(resolveEventResultsConflict(review,'debrief.notes','local').draft.debrief!.notes).toBe('Local Notes');expect(resolveEventResultsConflict(review,'debrief.notes','saved').draft.debrief!.notes).toBe('Other Notes');
 });
 it('retains newer Notes typing after an earlier canonical save acknowledgment',()=>{
  const submitted=withNotes('Submitted'),saved=withNotes('Submitted'),current={baseline:base,draft:withNotes('Newer unsaved'),conflict:false};
  const next=acknowledgeEventResultsSave(current,submitted,saved);expect(next.baseline.debrief!.notes).toBe('Submitted');expect(next.draft.debrief!.notes).toBe('Newer unsaved');expect(next.draft.notes).toBe(base.notes);
 });
});
