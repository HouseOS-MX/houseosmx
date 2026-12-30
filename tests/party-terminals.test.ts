import {afterEach,describe,expect,it,vi} from 'vitest';
import {isParty,partyTerminals,chargeTask,testTask} from '@/domain/party-terminals';
import {openingBlockers} from '@/domain/event-board';
import {linkPublishedActivities} from '@/domain/activity-publication';
import {partyBrief} from '@/domain/emergency-party';
import {executionPlanError} from '@/domain/event-execution-plan';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import {readHandoverEvents,watchEventLead} from '@/server/handover-events';

const storage=vi.hoisted(()=>({getSharedDocumentsRaw:vi.fn(),readSharedDocumentFields:vi.fn()}));
vi.mock('@/server/house-store',()=>storage);
const event:CalendarEvent={id:'party',title:'New Years Eve & Big Party',date:'2026-12-31',start:'21:00',end:'02:00',type:'EVENT',location:'Bar',owner:'Event Lead',status:'PUBLISHED',guestFacing:true,eventLeadPersonId:'lead'};
const plan:EventPlan={id:'plan-party',eventId:'party',status:'PUBLISHED',intention:'',guestPromise:'',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:''};
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});

describe('Party payments',()=>{
 it('adds only missing coverage and leaves existing NYE work and status untouched',()=>{
  const existing:EventPlan={...plan,departmentWork:[
   {id:'custom',task:'Charge all card terminals early at Front Desk, the entrance and both bars, including at least two Mercado Pago terminals for backup. Charge the radios and spare batteries.',department:'Bar',status:'DONE'},
   {id:'custom2',task:'Test connectivity and payment at Front Desk, the entrance and each bar. Verify at least two charged, working Mercado Pago terminals and name the person who switches payment systems if Parrot fails.',department:'Front Desk',status:'BLOCKED',blockedReason:'Offline'}
  ]};
  expect(partyTerminals(event,existing)).toBe(existing);
  for(const [index,task] of [testTask,chargeTask].entries()){
   const row=existing.departmentWork![index];
   const covered=partyTerminals(event,{...existing,departmentWork:[row]});
   expect(covered.departmentWork).toEqual([row,expect.objectContaining({task})]);
   expect(partyTerminals(event,covered)).toBe(covered);
  }
 });
 it('supports opt-in, known live music and early or overnight starts',()=>{
  for(const name of ['Mother Funkers','Motherfunkers','Saturday BD parties','Fiesta mexicana','Pool party'])expect(isParty(name)).toBe(true);
  const other={...event,title:'Karaoke',start:'01:00'};
  expect(partyTerminals(other,plan)).toBe(plan);
  expect(partyTerminals(other,plan,undefined,true).departmentWork?.map(a=>a.scheduledAt)).toEqual(['2026-12-30T23:00','2026-12-31T00:10']);
  expect(partyTerminals({...event,start:'TBD'},plan)).toBe(plan);
  expect(partyTerminals(event,{...plan,status:'ARCHIVED'}).departmentWork).toBeUndefined();
 });
 it('covers publish, excluding history and unrelated writes',()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-31T17:00:00Z'));
  const published={calendarEvents:[event],eventPlans:[plan]} as ToolsState;
  const draft={...published,eventPlans:[{...plan,status:'DRAFT'}]} as ToolsState;
  expect(linkPublishedActivities(draft,published).eventPlans[0].departmentWork).toHaveLength(2);
  expect(linkPublishedActivities(published,published)).toBe(published);
  vi.setSystemTime(new Date('2027-01-01T04:00:00Z'));
  expect(linkPublishedActivities(draft,published)).toBe(published);
 });
 it('uses the same required rows in the standby brief, Handover and Event Lead reminders',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-31T16:55:00Z'));
  vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');
  const covered=partyBrief(event),actor={id:'login',userCode:'41'};
  expect(executionPlanError(covered)).toBeNull();
  const payments=openingBlockers(event,covered).filter(a=>a.id.startsWith('terminal-'));
  expect(payments).toMatchObject([
   {stage:'prep',scheduledAt:'2026-12-31T11:00',status:'OPEN',task:chargeTask},
   {stage:'flight',scheduledAt:'2026-12-31T20:10',status:'OPEN',task:testTask}
  ]);
  const state={calendarEvents:[event],eventPlans:[covered],people:[{id:'lead',authUserId:actor.id,userCode:actor.userCode,active:true}],scheduleAssignments:[],schedulePublications:{}};
  storage.readSharedDocumentFields.mockResolvedValue({scope:'tools',revision:4,state});
  storage.getSharedDocumentsRaw.mockResolvedValue(new Map());
  const pending=async()=>(await readHandoverEvents(new Set(['lead']))).items.filter(row=>row.id.includes(':action:terminal-'));
  expect(await pending()).toHaveLength(2);
  expect((await watchEventLead(actor)).cues).toMatchObject([{status:'Due soon',title:expect.stringContaining(chargeTask)}]);
  payments[0].status='DONE';
  expect(await pending()).toHaveLength(1);
  expect((await watchEventLead(actor)).cues).toHaveLength(0);
  expect(partyTerminals(event,plan,covered).departmentWork![0].status).toBe('DONE');
 });
});
