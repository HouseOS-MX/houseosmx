import {describe,expect,it} from 'vitest';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {EventCloseoutStatus} from '@/components/EventCloseoutStatus';
import {eventCloseout,eventDebriefComplete,eventEndAt,eventResultsComplete,preserveEventCloseoutCompletion} from '@/domain/event-closeout';
import type {CalendarEvent,EventDebrief,EventPlan,EventSuccessMeasure} from '@/domain/tools';

const event=(patch:Partial<CalendarEvent>={}):CalendarEvent=>({id:'event',title:'Karaoke',type:'EVENT',date:'2026-09-23',start:'20:00',end:'23:00',location:'Bar',owner:'Juliette',status:'PUBLISHED',guestFacing:true,...patch});
const measure=(patch:Partial<EventSuccessMeasure>={}):EventSuccessMeasure=>({id:'attendance',name:'Attendance',unit:'guests',metric:'manual',target:40,actual:35,actualVerification:'VERIFIED_MANUAL',actualSource:'Event lead count',actualActor:'Juliette',actualRecordedAt:'2026-09-24T05:30:00.000Z',explanation:'Counted at close',...patch});
const debrief=(patch:Partial<EventDebrief>={}):EventDebrief=>({worked:'Warm hosting',improve:'Start setup earlier',surprised:'Late walk-ins',nextChange:'Open doors sooner',improvementOwner:'Juliette',standardRevision:'',...patch});
const plan=(patch:Partial<EventPlan>={}):EventPlan=>({id:'plan',eventId:'event',status:'PUBLISHED',intention:'Host',guestPromise:'Welcome',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',successMeasures:[measure()],debrief:debrief(),...patch});

describe('EB-17 event closeout deadline and accountability',()=>{
 it('calculates the Mexico City event end and due timestamp exactly 24 hours later',()=>{const end=eventEndAt(event());expect(end).toBe('2026-09-24T05:00:00.000Z');expect(eventCloseout(event(),plan(),new Date('2026-09-24T06:00:00Z')).dueAt).toBe('2026-09-25T05:00:00.000Z')});
 it('handles cross-midnight occurrence end time',()=>expect(eventEndAt(event({start:'20:00',end:'01:00'}))).toBe('2026-09-24T07:00:00.000Z'));
 it('keeps an event still running NOT_DUE',()=>expect(eventCloseout(event(),plan(),new Date('2026-09-24T04:59:00Z')).status).toBe('NOT_DUE'));
 it('marks incomplete closeout DUE before the deadline',()=>expect(eventCloseout(event(),plan({debrief:undefined}),new Date('2026-09-24T12:00:00Z')).status).toBe('DUE'));
 it('marks incomplete closeout OVERDUE only after the deadline',()=>expect(eventCloseout(event(),plan({debrief:undefined}),new Date('2026-09-25T11:00:00Z'))).toMatchObject({status:'OVERDUE',overdueMinutes:360}));
 it('requires both Results and Debrief for COMPLETE',()=>{expect(eventCloseout(event(),plan(),new Date('2026-09-24T12:00:00Z')).status).toBe('COMPLETE');expect(eventCloseout(event(),plan({debrief:undefined}),new Date('2026-09-24T12:00:00Z')).status).toBe('DUE');expect(eventCloseout(event(),plan({successMeasures:[measure({actual:undefined,actualVerification:undefined})]}),new Date('2026-09-24T12:00:00Z')).status).toBe('DUE')});
 it('accepts explicit UNKNOWN with explanation without fabricating zero',()=>{const unknown=measure({actual:undefined,actualVerification:'UNKNOWN',actualSource:undefined,actualRecordedAt:undefined,explanation:'Door count was unavailable'});expect(eventResultsComplete(plan({successMeasures:[unknown]}))).toBe(true);expect(unknown.actual).toBeUndefined()});
 it('does not count an empty structured debrief as complete',()=>{expect(eventDebriefComplete({worked:'',improve:'',surprised:'',nextChange:'',improvementOwner:'',standardRevision:''})).toBe(false);expect(eventDebriefComplete(debrief())).toBe(true)});
 it('surfaces a missing Event Lead without inventing Management',()=>expect(eventCloseout(event({owner:''}),plan(),new Date('2026-09-24T12:00:00Z'))).toMatchObject({owner:null,ownerMissing:true,status:'COMPLETE'}));
 it('does not create false overdue when event end time is missing',()=>expect(eventCloseout(event({end:'TBD'}),plan({debrief:undefined}),new Date('2026-10-01T00:00:00Z'))).toMatchObject({status:'INCOMPLETE',dueAt:null,overdueMinutes:null}));
 it('preserves original dueAt and first completedAt after late completion',()=>{const now=new Date('2026-09-26T05:00:00Z'),saved=preserveEventCloseoutCompletion(event(),plan(),now),later=preserveEventCloseoutCompletion(event(),saved,new Date('2026-09-27T05:00:00Z'));expect(saved.closeoutCompletedAt).toBe(now.toISOString());expect(later.closeoutCompletedAt).toBe(now.toISOString());expect(eventCloseout(event(),later,new Date('2026-09-27T05:00:00Z'))).toMatchObject({status:'COMPLETE',dueAt:'2026-09-25T05:00:00.000Z',completedAt:now.toISOString()})});
 it('does not turn archived historical occurrences into active overdue alerts',()=>expect(eventCloseout(event({status:'ARCHIVED',date:'2020-01-01'}),plan({debrief:undefined}),new Date('2026-09-27T05:00:00Z'))).toMatchObject({status:'NOT_DUE',overdueMinutes:null}));
 it('does not turn an unpublished historical draft into an active overdue alert',()=>expect(eventCloseout(event({status:'DRAFT',date:'2020-01-01'}),plan({debrief:undefined}),new Date('2026-09-27T05:00:00Z'))).toMatchObject({status:'NOT_DUE',overdueMinutes:null}));
 it('renders the concise Event Command accountability state',()=>{const html=renderToStaticMarkup(React.createElement(EventCloseoutStatus,{event:event({owner:''}),plan:plan({debrief:undefined}),now:new Date('2026-09-24T12:00:00Z')}));for(const text of ['Event closeout','OWNER MISSING','Results','Complete','Debrief','Missing','DUE'])expect(html).toContain(text);expect(html).not.toContain('<b>Management</b>')});
});
