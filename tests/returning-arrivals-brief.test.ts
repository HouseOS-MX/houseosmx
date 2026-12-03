import {describe,expect,it} from 'vitest';
import {withReturningArrivalsBrief} from '@/server/returning-arrivals-brief';
import {captureReturningArrivalsBaseline} from '@/domain/returning-arrivals';
import {arrivalInput} from './helpers/returning-arrivals-fixture';
import type {DailyBriefOperationalView} from '@/domain/daily-brief-operational-view';
const view:DailyBriefOperationalView={version:1,sections:[{title:'Original',paragraphs:['Preserve this section.']}],successConditions:['Existing standard'],commitments:[]};
describe('published returning-arrivals baseline narrative',()=>{
 it('does not amend legacy editions with missing baseline fields',()=>expect(withReturningArrivalsBrief(view,undefined)).toBe(view));
 it('makes an unavailable new snapshot explicit rather than manufacturing zero',()=>{const v=withReturningArrivalsBrief(view,null);expect(v.sections[1].paragraphs.join(' ')).toContain('could not be confirmed');expect(JSON.stringify(v)).not.toContain('0 returning');expect(v.sections[0]).toBe(view.sections[0]);});
 it('includes all saved arrivals, keeps unknowns explicit and never mutates its original source',()=>{
  const b=captureReturningArrivalsBaseline(arrivalInput(Array.from({length:14},(_,n)=>({guestID:'G'+n,reservationID:'R'+n,guestName:'Example '+n,returning:n===13?null:true,stayCount:n===13?null:3,lastStayDate:'2026-10-10'})))),original=JSON.stringify(b),v=withReturningArrivalsBrief(view,b),text=v.sections[1].paragraphs.join(' ');
  expect(text).toContain('13 confirmed returning guests');expect(text).toContain('Example 12');expect(text).toContain('1 identified guest histories pending');expect(text).toContain('without changing this published edition');expect(JSON.stringify(b)).toBe(original);expect(v.successConditions).toBe(view.successConditions);
 });
 it('distinguishes a true complete empty result from partial missing profiles',()=>{
  const b=captureReturningArrivalsBaseline(arrivalInput([]));expect(withReturningArrivalsBrief(view,b).sections[1].paragraphs.join(' ')).toContain('complete matching arrival histories');
  b.view!.confirmedReturning=null;b.view!.missingProfiles=5;b.view!.complete=false;const text=withReturningArrivalsBrief(view,b).sections[1].paragraphs.join(' ');expect(text).toContain('5 guest profiles missing');expect(text).not.toContain('No returning guests');
 });
});
