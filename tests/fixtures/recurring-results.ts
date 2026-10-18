import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import {recurrenceState,recurrenceStandard,recurrenceSeries} from './recurring-activity';

export const resultEventIds=['synthetic-results-2026-10-08','synthetic-results-2026-10-15'] as const;
export const historicalActor={actorUserId:'synthetic-historian',actorName:'Synthetic Historian',actorUserCode:'90',actorRole:'General Manager'};
export function resultsFixture():ToolsState{
 const state=recurrenceState();
 state.standards=[structuredClone(recurrenceStandard)];
 state.activityRecurrenceSeries=[recurrenceSeries()];
 state.calendarEvents=resultEventIds.map((id,index):CalendarEvent=>({id,title:'Synthetic recurring social',date:index?'2026-10-15':'2026-10-08',start:'19:30',end:'23:00',type:'ACTIVITY',status:'PUBLISHED',location:'Synthetic room',owner:'Management',guestFacing:true,recurrenceSeriesId:'REC-weekly-music'}));
 state.eventPlans=state.calendarEvents.map((event):EventPlan=>({id:'plan-'+event.id,eventId:event.id,status:'PUBLISHED',intention:'Synthetic hosted social',guestPromise:'Synthetic shared activity',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',successMeasures:[],departmentWork:[{id:'action-'+event.id,department:'Activities',task:'Synthetic setup',status:'OPEN',owner:'Management',phase:'BEFORE',scheduledAt:event.date+'T19:00',observation:'Existing synthetic observation',observedBy:'Synthetic Historian',observedAt:'2026-10-09T01:00:00Z'}],performance:{capacity:100,facts:{AVERAGE_ATTENDANCE:{value:20,verification:'VERIFIED_MANUAL',source:'Synthetic historical count',actor:historicalActor.actorName,recordedAt:'2026-10-09T01:00:00Z'}}},debrief:{worked:'Existing synthetic learning',improve:'Count consistently',surprised:'Synthetic surprise',nextChange:'Second checkpoint',improvementOwner:'Management',standardRevision:''}}));
 return state;
}
