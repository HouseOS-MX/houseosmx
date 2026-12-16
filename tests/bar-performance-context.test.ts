import {describe,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({many:vi.fn(),one:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFieldsMany:f.many,readSharedDocumentFields:f.one}));
import {withSavedGuestContext,withSavedToolsContext,additionalBarContext} from '@/server/bar-performance-context';
import {emptyBarDay} from '@/domain/bar-performance-report';
const date='2026-12-02',day=()=>emptyBarDay(date),document=(scope:string,state:unknown)=>({scope,state,revision:7,updatedAt:'2026-12-03T13:00:00Z',updatedBy:''});
describe('saved-only additional Bar Performance context',()=>{
 it('projects dated published plans with exact split and overnight overlap; excludes drafts, wrong dates and departments',()=>{
  const rows=[{date,start:'17:00',end:'18:00',function:'Bar',person:'Synthetic Bar',position:'Early support',status:'PUBLISHED',personId:'synthetic-person'}, {date,start:'19:00',end:'00:30',function:'Bar',person:'Synthetic Bar',position:'Late coverage',status:'PUBLISHED',personId:'synthetic-person'}, {date:'2026-12-03',start:'00:00',end:'07:00',function:'Front Desk',person:'Synthetic FD',position:'Night',status:'PUBLISHED'}, {date,start:'18:00',end:'22:00',function:'Bar',person:'Unpublished',position:'Draft',status:'DRAFT'}];
  const d=withSavedToolsContext(day(),document('tools',{scheduleAssignments:rows,calendarEvents:[],eventPlans:[]}));
  expect(d.roster).toHaveLength(3);expect(d.hours.find(h=>h.hour===17)?.bar).toContain('Early support');expect(d.hours.find(h=>h.hour===18)?.bar).toBe('');expect(d.hours.find(h=>h.hour===19)?.bar).toContain('Late coverage');expect(d.hours.find(h=>h.hour===0)?.bar).toContain('ends 2026-12-03');expect(d.hours.find(h=>h.hour===0)?.fd).toContain('Synthetic FD');expect(JSON.stringify(d)).not.toContain('Unpublished');expect(d.contextNote).toContain('revision 7');
 });
 it('returns only selected published event/debrief fields, not private human attribution or unrelated events',()=>{
  const d=withSavedToolsContext(day(),document('tools',{scheduleAssignments:[],calendarEvents:[{id:'event-one',date,title:'Synthetic event',type:'EVENT',status:'PUBLISHED',start:'20:00',end:'23:00'},{id:'draft',date,title:'Private draft',type:'EVENT',status:'DRAFT'}],eventPlans:[{eventId:'event-one',debrief:{whatWorked:'Synthetic reported context',humanAttribution:{private:'SECRET'}},performance:{facts:{PEAK_ATTENDANCE:{value:12,source:'Reported',verification:'VERIFIED_MANUAL',actor:'PRIVATE_ACTOR'}}},departmentWork:[{task:'Invite interested guests',department:'Front Desk',status:'DONE'}]}]}));
  expect(d.events).toHaveLength(1);expect(d.events![0]).toMatchObject({id:'event-one',peak:12,doneInvites:1});expect(d.events![0].notes).toContain('Synthetic reported context');expect(JSON.stringify(d)).not.toContain('SECRET');expect(JSON.stringify(d)).not.toContain('PRIVATE_ACTOR');expect(JSON.stringify(d)).not.toContain('Private draft');
 });
 it('does not turn a failed/missing Tools read into an empty confirmed roster',()=>{expect(withSavedToolsContext(day(),null).roster).toBeNull();expect(withSavedToolsContext(day(),document('tools',{})).events).toBeNull()});
 it('reuses strict country scope validation and preserves explicit nationality versus residence fallback without game zeros',()=>{
  const s={version:1,date,generatedAt:'2026-12-02T13:00:00Z',refreshedAt:'2026-12-02T15:00:00Z','data.today.property.id':'8335835769864192','data.today.date':date,'data.guests.date':date,'data.today.counts':{inHouseGuests:4,arrivals:2,occupancyPct:75},'data.guests.nationalities':{totalGuests:4,representedGuests:1,unknownGuests:3,countries:[{code:'DE',name:'Germany',count:1}]},'data.guests.guestCountriesRepresented':{totalGuests:4,representedGuests:3,unknownGuests:1,fromExplicitNationality:1,fromResidenceFallback:2,countries:[{code:'DE',name:'Germany',count:3}]}};
  const d=withSavedGuestContext(day(),document('daily-house-brief:'+date,s));expect(d).toMatchObject({guests:4,arrivals:2,occupancy:75,unknownNationality:3,unknownCountry:1});expect(d.countries).toEqual([{code:'DE',name:'Germany',nationality:1,represented:3,residenceFallback:2,taps:null}]);
  expect(withSavedGuestContext(day(),document('daily-house-brief:'+date,{...s,'data.today.property.id':'foreign'})).countries).toBeNull();
 });
 it('reads only selected saved fields, tolerates independent source failures and never loads providers/people/audit',async()=>{
  f.many.mockRejectedValue(Error('synthetic unavailable'));f.one.mockResolvedValue(document('tools',{scheduleAssignments:[],calendarEvents:[],eventPlans:[]}));const result=await additionalBarContext([day()]);expect(result[0].guests).toBeNull();expect(result[0].roster).toEqual([]);expect(f.many).toHaveBeenCalledWith(['daily-house-brief:'+date],expect.arrayContaining(['data.today.counts']));expect(f.one).toHaveBeenCalledExactlyOnceWith('tools',['scheduleAssignments','calendarEvents','eventPlans']);
 });
});
it('uses the same debrief rules as Event Performance and never substitutes total night revenue',()=>{
 const fact={value:250,source:'Receipts',verification:'VERIFIED_SOURCE',recordedAt:'2026-12-03T08:30:00Z'};
 const result=(facts:unknown)=>withSavedToolsContext(day(),document('tools',{scheduleAssignments:[],calendarEvents:[{id:'one',date,title:'Quiz',type:'ACTIVITY',status:'PUBLISHED'}],eventPlans:[{eventId:'one',performance:{participants:12,facts}}]})).events![0].result;
 expect(result({FULL_NIGHT_BAR_REVENUE:fact})).toMatchObject({participants:12,barRevenue:null});
 expect(result({UNIQUE_EVENT_PARTICIPANTS:{...fact,verification:'DRAFT'},EVENT_ATTRIBUTED_BAR_REVENUE:{...fact,verification:'DRAFT'}})).toMatchObject({participants:null,barRevenue:null});
 expect(result({UNIQUE_EVENT_PARTICIPANTS:{...fact,value:0},EVENT_ATTRIBUTED_BAR_REVENUE:fact})).toMatchObject({participants:0,barRevenue:250});
});
