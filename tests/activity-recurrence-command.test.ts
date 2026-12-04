import {describe,expect,it} from 'vitest';
import {applyActivityRecurrenceCommand} from '@/domain/activity-recurrence-command';
import {generateRecurringActivities,saveRecurringSeries,upgradeRecurringSeriesStandard,type RecurrenceClock} from '@/domain/activity-recurrence';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {sharedDocumentResponse} from '@/server/shared-document-response';
import {recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';

const clock:RecurrenceClock={date:'2026-11-04',time:'10:00',iso:'2026-11-04T16:00:00Z'};
function fixture(){
 const state=recurrenceState();const v5={...structuredClone(state.standards[0]),id:'beer-v5',version:5},v6={...structuredClone(v5),id:'beer-v6',version:6};
 state.standards=[v5,v6];
 const old={...recurrenceSeries(),id:'old-beer',weekday:4,startDate:'2026-10-01',endDate:'2026-10-29',activityStandardId:v5.id,activityStandardVersion:5};
 const saved=saveRecurringSeries(state,old,{...clock,date:'2026-10-01'}).state;
 saved.calendarEvents[0].recurrenceOverride=true;saved.calendarEvents[0].title='Retained local edit';saved.eventPlans[0].performance={participants:12};saved.eventPlans[0].debrief={summary:'Retained historical fixture'} as never;
 saved.scheduleAssignments=[{id:'retained-assignment',eventId:saved.calendarEvents[0].id} as never];
 return {state:saved,series:{...old,id:'new-beer',startDate:'2026-11-05',endDate:'2027-03-25',activityStandardId:v6.id,activityStandardVersion:6}};
}
describe('bounded recurring Activity commands',()=>{
 it('continues with v6 without rewriting v5 identities, history, plans, edits or assignments',()=>{
  const {state,series}=fixture(),before=JSON.stringify(state),result=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Authenticated manager',clock);
  expect(JSON.stringify(state)).toBe(before);expect(result.created).toBe(12);expect(result.state.activityRecurrenceSeries?.find(row=>row.id===series.id)).toMatchObject({activityStandardVersion:6,endDate:'2027-03-25',generatedThrough:'2027-01-26',createdBy:'Authenticated manager',createdAt:clock.iso});
  expect(result.state.calendarEvents.slice(0,state.calendarEvents.length)).toEqual(state.calendarEvents);expect(result.state.eventPlans.slice(0,state.eventPlans.length)).toEqual(state.eventPlans);expect(result.state.activityRecurrenceSeries?.[0]).toEqual(state.activityRecurrenceSeries?.[0]);expect(result.state.scheduleAssignments).toEqual(state.scheduleAssignments);expect(result.state.standards).toEqual(state.standards);
  expect(result.state.calendarEvents.filter(row=>row.recurrenceSeriesId===series.id).at(-1)?.date).toBe('2027-01-21');
 });
 it('recognizes the original create after a later pause and rejects a different request under its ID',()=>{
  const {state,series}=fixture();
  const original={action:'CREATE',series};
  const first=applyActivityRecurrenceCommand(state,original,'Manager',clock).state;
  const paused=applyActivityRecurrenceCommand(first,{action:'SAVE',series:{...series,active:false}},'Manager',clock).state;
  expect(applyActivityRecurrenceCommand(paused,original,'Manager',clock).state).toBe(paused);
  expect(()=>applyActivityRecurrenceCommand(paused,{...original,series:{...series,endDate:'2027-03-26'}},'Manager',clock)).toThrow(/another weekly series/);
 });
 it('Refresh Horizon preserves an ended series pin and end date and creates no continuation',()=>{const {state}=fixture(),result=applyActivityRecurrenceCommand(state,{action:'REFRESH',seriesId:'old-beer'},'Manager',clock);expect(result.created).toBe(0);expect(result.state.activityRecurrenceSeries?.[0]).toMatchObject({endDate:'2026-10-29',activityStandardVersion:5});});
 it('an explicit Standard upgrade alone does not extend an ended series',()=>{const {state}=fixture(),result=upgradeRecurringSeriesStandard(state,'old-beer','beer-v6','Manager',clock);expect(result.created).toBe(0);expect(result.state.activityRecurrenceSeries?.[0]).toMatchObject({endDate:'2026-10-29',activityStandardVersion:6,previousActivityStandardVersion:5});});
 it('omits only completely blank manual placeholders in new plans, preserving the published source and all existing plans',()=>{
  const {state,series}=fixture();state.standards.find(row=>row.id==='beer-v6')!.activityDefinition!.successMeasures!.push({id:'blank',name:'',unit:'',metric:'manual',explanation:'',measurementScope:'FULL_NIGHT_BAR'});
  const before=JSON.stringify(state),result=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock);
  expect(JSON.stringify(state)).toBe(before);expect(result.state.standards).toEqual(state.standards);expect(result.state.eventPlans.slice(0,state.eventPlans.length)).toEqual(state.eventPlans);
  expect(result.state.eventPlans.slice(state.eventPlans.length).every(plan=>!plan.successMeasures?.some(row=>row.id==='blank'))).toBe(true);
  expect(sharedToolsDenial(state,result.state,{id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'},{id:'owner',displayName:'Owner',userCode:'00'})).toBeNull();
 });
 it.each([{name:'',unit:'MXN',target:20},{name:'',unit:'',target:0},{name:'',unit:'',explanation:'Meaningful note'},{name:'Configured',unit:''}])('never discards configured or partially authored measures %#',extra=>{
  const {state,series}=fixture();state.standards.find(row=>row.id==='beer-v6')!.activityDefinition!.successMeasures!.push(Object.assign({id:'retained',name:'',unit:'',metric:'manual' as const,explanation:''},extra));
  const result=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock);expect(result.state.eventPlans.at(-1)?.successMeasures?.some(row=>row.id==='retained')).toBe(true);
 });
 it('refresh and a repeated identical save use the same occurrence/plan IDs',()=>{const {state,series}=fixture(),first=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock),second=applyActivityRecurrenceCommand(first.state,{action:'SAVE',series},'Manager',clock),third=generateRecurringActivities(second.state,series.id,clock);expect(second.created).toBe(0);expect(third.created).toBe(0);expect(third.state.calendarEvents).toEqual(first.state.calendarEvents);expect(third.state.eventPlans).toEqual(first.state.eventPlans);});
 it('rejects a retry with a new series ID instead of duplicating dates',()=>{const {state,series}=fixture(),first=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock);expect(()=>applyActivityRecurrenceCommand(first.state,{action:'SAVE',series:{...series,id:'retry'}},'Manager',clock)).toThrow(/already has a recurring date/);});
 it('rejects an overlap beyond the 84-day materialized window',()=>{const {state,series}=fixture(),first=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock);expect(()=>applyActivityRecurrenceCommand(first.state,{action:'SAVE',series:{...series,id:'future-overlap',startDate:'2027-03-04'}},'Manager',clock)).toThrow(/2027-03-04/);});
 it('respects skipped dates when checking two finite series',()=>{const {state,series}=fixture();series.endDate='2026-11-05';series.skippedDates=['2026-11-05'];const first=applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock);expect(()=>applyActivityRecurrenceCommand(first.state,{action:'SAVE',series:{...series,id:'allowed',skippedDates:[]}},'Manager',clock)).not.toThrow();});
 it('protects a matching individually edited occurrence',()=>{const {state,series}=fixture();state.calendarEvents.push({...state.calendarEvents[0],id:'local-edition',date:'2026-11-05',recurrenceDate:'2026-11-05'});expect(()=>applyActivityRecurrenceCommand(state,{action:'SAVE',series},'Manager',clock)).toThrow(/already has an occurrence/);});
 it('requires the explicit version-upgrade command for existing series',()=>{const {state}=fixture();expect(()=>applyActivityRecurrenceCommand(state,{action:'SAVE',series:{...state.activityRecurrenceSeries![0],activityStandardId:'beer-v6',activityStandardVersion:6}},'Manager',clock)).toThrow(/Apply newer Standard/);});
 it.each([null,{}, {action:'DELETE',seriesId:'old-beer'},{action:'REFRESH',seriesId:4},{action:'SAVE',series:{}},{action:'REFRESH',seriesId:'old-beer',state:{}}])('rejects malformed or extra mutation intent %#',input=>{const {state}=fixture(),before=JSON.stringify(state);expect(()=>applyActivityRecurrenceCommand(state,input,'Manager',clock)).toThrow();expect(JSON.stringify(state)).toBe(before);});
 it('rejects malformed skips and unavailable Standards without mutation',()=>{const {state,series}=fixture();expect(()=>applyActivityRecurrenceCommand(state,{action:'SAVE',series:{...series,skippedDates:[2]}},'Manager',clock)).toThrow();expect(()=>applyActivityRecurrenceCommand(state,{action:'SAVE',series:{...series,activityStandardId:'missing'}},'Manager',clock)).toThrow(/not published/);});
});
describe('canonical Tools streaming response',()=>{
 it('streams a >4.5MB complete authorized envelope in bounded chunks and preserves Unicode',async()=>{
  const value={scope:'tools',revision:2,state:{notes:'x'.repeat(65_535)+'🍺 México '+ 'z'.repeat(4_800_000)}};
  const response=sharedDocumentResponse('tools',value),reader=response.body!.getReader(),chunks:Uint8Array[]=[];let total=0;
  for(;;){const next=await reader.read();if(next.done)break;expect(next.value.byteLength).toBeLessThanOrEqual(65_536);total+=next.value.byteLength;chunks.push(next.value);}
  expect(total).toBeGreaterThan(4_718_592);expect(chunks.length).toBeGreaterThan(70);const joined=new Uint8Array(total);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.length;}expect(JSON.parse(new TextDecoder().decode(joined))).toEqual(value);expect(response.headers.get('content-length')).toBeNull();expect(response.headers.get('cache-control')).toBe('no-store');
 });
 it('preserves conflict status and exact readback',async()=>{const value={error:'Conflict',current:{state:{retained:true}}};const response=sharedDocumentResponse('tools',value,409);expect(response.status).toBe(409);expect(await response.json()).toEqual(value);});
 it('keeps other shared scopes unchanged',async()=>{const response=sharedDocumentResponse('house',{count:3});expect(await response.json()).toEqual({count:3});expect(response.status).toBe(200);});
});
