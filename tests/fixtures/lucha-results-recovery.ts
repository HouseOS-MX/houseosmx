import {resultsFixture} from './recurring-results';
import type {EventDebrief,EventPlan} from '@/domain/tools';
export const luchaRecoveryEventId='synthetic-lucha-2026-10-20';
export const recoveryDebrief:EventDebrief={worked:'Synthetic shared experience',improve:'Synthetic counting method',surprised:'Synthetic turnout',nextChange:'Synthetic named counter',improvementOwner:'Synthetic manager',standardRevision:''};
export function luchaResultsRecoveryFixture(){
 const state=resultsFixture(),event=state.calendarEvents[1];
 Object.assign(event,{id:luchaRecoveryEventId,title:'Synthetic Lucha Libre',date:'2026-10-20',start:'19:30',end:'23:00'});
 const plan=state.eventPlans[1];plan.id='plan-'+event.id;plan.eventId=event.id;delete plan.debrief;plan.performance={capacity:180,ticketPrice:0};
 plan.departmentWork=Array.from({length:31},(_,i)=>({id:'synthetic-lucha-action-'+i,department:'Activities',task:'Synthetic Lucha task '+(i+1),status:[9,11,12,14].includes(i)?'BLOCKED':'DONE',owner:'Management',phase:'BEFORE',scheduledAt:'2026-10-02T11:00',observation:i===0?'Synthetic retained observation':'',blockedReason:[9,11,12,14].includes(i)?'Synthetic retained reason':''}));
 plan.successMeasures=[{id:'synthetic-participation',name:'Participation rate',metric:'participationRate',unit:'Percentage',target:50,denominator:'UNIQUE_EVENT_PARTICIPANTS',measurementScope:'FULL_NIGHT_BAR',explanation:''},{id:'synthetic-revenue',name:'Bar revenue',metric:'eventRevenue',unit:'pesos',target:15000,numerator:'FULL_NIGHT_BAR_REVENUE',measurementScope:'FULL_NIGHT_BAR',explanation:''},{id:'synthetic-spend',name:'Average guest spend',metric:'averageGuestSpend',unit:'pesos',target:300,numerator:'FULL_NIGHT_BAR_REVENUE',denominator:'UNIQUE_EVENT_PARTICIPANTS',measurementScope:'FULL_NIGHT_BAR',explanation:''}];
 return state;
}
export const recoveryPlan=():EventPlan=>luchaResultsRecoveryFixture().eventPlans[1];
