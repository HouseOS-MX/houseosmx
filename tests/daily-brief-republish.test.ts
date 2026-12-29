import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),refresh:vi.fn(),horizon:vi.fn(),sources:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mocks.read,readSharedDocumentFields:mocks.read,saveSharedDocument:mocks.save}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({readDailyBriefSnapshot:vi.fn(),refreshDailyBriefSnapshotFromFreshSources:mocks.refresh}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:mocks.horizon}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getBirthdayPartyContexts:async()=>({})}));
vi.mock('@/server/preview-guest-fixtures',()=>({readPreviewBirthdayHorizon:async()=>null,readPreviewGuestConfig:async()=>null}));
vi.mock('@/server/daily-brief-source-read',()=>({readDailyBriefSources:mocks.sources}));
import {currentBriefProgramming,publishDailyBrief,republishDailyBrief,readPublishedDailyBrief,withCurrentDailyBriefExceptions} from '@/server/published-daily-house-brief';
const date='2026-10-03',scope=`published-daily-house-brief:${date}`,stamp=`${date}T13:05:00Z`;
let documents:Map<string,any>;
const core=()=>({version:1,date,generatedAt:stamp,refreshedAt:stamp,data:{today:{date,counts:{inHouseGuests:15,arrivalUnits:4,departureUnits:7,pendingDepartureUnits:7,vacantDirtyUnits:2}},turnover:{date,plannedUnits:7,releasedUnits:0,pendingDepartureUnits:7,extendedUnits:0},guests:{date,upcomingBirthdays:[],birthdayHorizonDays:7,guestDataCoverage:{dobUnknown:null,dobCoverageStatus:'UNAVAILABLE'}}}});
const prior=()=>({version:1,date,briefTime:'07:00',generatedAt:stamp,sourceSnapshotGeneratedAt:stamp,data:{...core().data,guestMoments:{},programming:[],coverage:[],exceptions:[{id:'history',kind:'CONTROL',title:'No-show · prior history',summary:'Retain original audit',owner:null,deadline:null}]}});
beforeEach(()=>{
 vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date(`${date}T15:00:00Z`));
 documents=new Map([[scope,{scope,revision:4,state:prior()}],['tools',{scope:'tools',revision:9,state:{standards:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],people:[]}}],['house',{scope:'house',revision:3,state:{guestCases:[]}}],['guest-moments',{scope:'guest-moments',revision:2,state:{}}]]);
 mocks.read.mockImplementation(async(key:string)=>structuredClone(documents.get(key)??null));
 mocks.save.mockImplementation(async(key:string,state:any,expected:number,actor:string)=>{const existing=documents.get(key);if((existing?.revision??0)!==expected)return{ok:false};const doc={scope:key,revision:expected+1,state:structuredClone(state),actor};documents.set(key,doc);return{ok:true,document:doc};});
 mocks.refresh.mockResolvedValue(core());mocks.horizon.mockResolvedValue({upcomingBirthdays:[],diagnostics:{complete:true}});
 mocks.sources.mockResolvedValue({threeS:{signals:[]},control:{items:[]},queue:{date,turnover:[],arrivalReadiness:[]}});
});
describe('Same-day retained Daily Brief editions',()=>{
 it('republishes from fresh canonical facts and preserves exact prior publication atomically',async()=>{
  const original=structuredClone(documents.get(scope)),operational=[...documents].filter(([key])=>key!==scope);
  const brief=await republishDailyBrief(date,'Existing Owner',stamp);
  expect(brief?.data.today?.counts.inHouseGuests).toBe(15);expect(brief?.operationalView?.sections[0].paragraphs[0]).toContain('15 guests');
  expect(brief?.publicationHistory).toEqual([{revision:4,republishedAt:`${date}T15:00:00.000Z`,republishedBy:'Existing Owner',brief:original.state}]);
  expect(await readPublishedDailyBrief(date)).toEqual(brief);expect(await withCurrentDailyBriefExceptions(brief!)).toBe(brief);
  expect([...documents].filter(([key])=>key!==scope)).toEqual(operational);expect(mocks.save).toHaveBeenCalledTimes(1);expect(mocks.save.mock.calls[0][0]).toBe(scope);
 });
 it('keeps ordinary publication immutable and does not refresh sources',async()=>{const brief=await publishDailyBrief(date);expect(brief?.generatedAt).toBe(stamp);expect(mocks.refresh).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('rejects stale operator input before regeneration',async()=>{await expect(republishDailyBrief(date,'Owner',`${date}T13:00:00Z`)).rejects.toThrow('changed');expect(mocks.refresh).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('rejects a concurrent edition rather than replacing or reporting it as this save',async()=>{mocks.sources.mockImplementation(async()=>{documents.get(scope).revision++;return{threeS:{signals:[]},control:{items:[]},queue:{date,turnover:[],arrivalReadiness:[]}};});await expect(republishDailyBrief(date,'Owner',stamp)).rejects.toThrow('changed during regeneration');expect(mocks.save).not.toHaveBeenCalled();expect(documents.get(scope).state).toEqual(prior());});
 it('does not publish or archive when required fresh sources are missing',async()=>{mocks.refresh.mockResolvedValue(null);expect(await republishDailyBrief(date,'Owner',stamp)).toBeNull();expect(mocks.save).not.toHaveBeenCalled();expect(documents.get(scope).state).toEqual(prior());});
 it('withholds publication on incomplete birthday evaluation or mismatched operational date',async()=>{mocks.horizon.mockResolvedValue({upcomingBirthdays:[],diagnostics:{complete:false}});expect(await republishDailyBrief(date,'Owner',stamp)).toBeNull();expect(mocks.save).not.toHaveBeenCalled();mocks.horizon.mockResolvedValue({upcomingBirthdays:[],diagnostics:{complete:true}});mocks.sources.mockResolvedValue({threeS:{signals:[]},control:{items:[]},queue:{date:'2026-10-02',turnover:[],arrivalReadiness:[]}});await expect(republishDailyBrief(date,'Owner',stamp)).rejects.toThrow('do not match');});
 it('does not present missing Tools or House source records as empty operational truth',async()=>{documents.delete('tools');expect(await republishDailyBrief(date,'Owner',stamp)).toBeNull();expect(mocks.save).not.toHaveBeenCalled();});
 it('rejects a different source snapshot instead of mixing physical pictures',async()=>{mocks.sources.mockResolvedValue({threeS:{signals:[]},control:{items:[]},queue:{date,asOf:'2026-10-03T14:55:00Z',turnover:[],arrivalReadiness:[]}});await expect(republishDailyBrief(date,'Owner',stamp)).rejects.toThrow('source snapshot');expect(mocks.save).not.toHaveBeenCalled();});
 it('fails visibly when a write cannot be confirmed by retained readback',async()=>{mocks.save.mockResolvedValue({ok:true,document:{revision:5}});await expect(republishDailyBrief(date,'Owner',stamp)).rejects.toThrow('could not be confirmed');});
 it('retains each prior edition without recursive history and survives JSON storage',async()=>{await republishDailyBrief(date,'Owner',stamp);vi.setSystemTime(new Date(`${date}T16:00:00Z`));const second=await republishDailyBrief(date,'Owner',`${date}T15:00:00.000Z`);expect(second?.publicationHistory).toHaveLength(2);expect(second?.publicationHistory?.[1].brief).not.toHaveProperty('publicationHistory');documents.get(scope).state=JSON.parse(JSON.stringify(second));expect((await readPublishedDailyBrief(date))?.publicationHistory?.[0].brief).toEqual(prior());});
});

it('publishes the new frozen arrivals baseline once with all positive names and leaves later changes out of that edition',async()=>{
 const {captureReturningArrivalsBaseline}=await import('@/domain/returning-arrivals');const {arrivalInput}=await import('./helpers/returning-arrivals-fixture');
 const input=arrivalInput(Array.from({length:12},(_,n)=>({guestID:'G'+n,reservationID:'R'+n,guestName:'Arrival Example '+n,returning:n===11?null:true,stayCount:n===11?null:2,lastStayDate:'2026-09-10'})),date,stamp);
 const baseline=captureReturningArrivalsBaseline(input),snapshot=core();Object.assign(snapshot.data.guests,{returningArrivalsBaseline:baseline});mocks.refresh.mockResolvedValue(snapshot);documents.delete(scope);
 const brief=await publishDailyBrief(date),first=JSON.stringify(documents.get(scope));expect(brief?.data.guests?.returningArrivalsBaseline).toEqual(baseline);expect(brief?.operationalView?.sections.find(s=>s.title==='Returning guests arriving today.')?.paragraphs.join(' ')).toContain('Arrival Example 10');expect(mocks.save).toHaveBeenCalledTimes(1);
 Object.assign(snapshot.data.guests,{returningArrivalsBaseline:null});expect(await publishDailyBrief(date)).toEqual(brief);expect(JSON.stringify(documents.get(scope))).toBe(first);expect(mocks.save).toHaveBeenCalledTimes(1);
});

describe('Daily Brief programming uses the event start date',()=>{
 const overnight={id:'yesterday',type:'EVENT',date:'2026-10-02',endDate:date,title:'Evening celebration',start:'19:00',end:'01:00',status:'PUBLISHED',location:'Rooftop',owner:'Lead'};
 it('publishes tonight’s overnight event and activity while keeping overnight staff coverage',async()=>{
  const tools=documents.get('tools').state;
  tools.calendarEvents=[overnight,{...overnight,id:'tonight',date,endDate:'2026-10-04'},
   {...overnight,id:'sing',type:'ACTIVITY',title:'Karaoke',date,start:'18:00',end:'23:00'},
   {...overnight,id:'draft',status:'DRAFT',date,endDate:'2026-10-04'}];
  tools.scheduleAssignments=[{id:'night',date:overnight.date,start:'23:00',end:'07:00',endDate:date,status:'PUBLISHED',function:'Night',position:'Night',person:'Example',personId:'p1'}];
  const brief=await republishDailyBrief(date,'Owner',stamp);
  expect(brief?.data.programming.map(item=>[item.id,item.date])).toEqual([['sing',date],['tonight',date]]);
  expect(brief?.data.coverage).toEqual(tools.scheduleAssignments);
  expect(await readPublishedDailyBrief(date)).toEqual(brief);
 });

 it('corrects both displays from the saved edition without changing it or consulting the live calendar',async()=>{
  const {composeDailyBrief,dailyBriefDisplayView}=await import('@/domain/daily-brief-operational-view');
  const {frontDeskDailyBrief}=await import('@/domain/front-desk-daily-brief');
  const saved=documents.get(scope).state;
  const item={id:'yesterday',title:'Evening celebration',start:'19:00',location:'Rooftop',owner:'Lead',standardTitle:null,departmentWork:[],
   readiness:{state:'READY',required:22,authority:'APPROVED_EXECUTION_BRIEF',readyBy:'2026-10-02T21:00:00.000Z'}};
  saved.data.programming=[item,{...item,id:'same-time',title:'Music',readiness:{...item.readiness,readyBy:'2026-10-03T21:00:00.000Z'}},
   {...item,id:'early',start:'01:00',title:'Early activity',readiness:{...item.readiness,readyBy:'2026-10-03T03:00:00.000Z'}},
   {...item,id:'undated',title:'Missing deadline',readiness:undefined}];
  saved.operationalView=composeDailyBrief(saved);
  saved.operationalView.sections.push({title:'Returning guests arriving today.',paragraphs:['Saved section']});
  saved.publicationHistory=[{revision:3,brief:structuredClone(saved)}];
  const original=structuredClone(saved);
  expect(JSON.stringify(saved.operationalView)).toContain('Evening celebration is tonight');
  const brief=(await readPublishedDailyBrief(date))!;
  for(const view of [dailyBriefDisplayView(brief),frontDeskDailyBrief(brief,false).view]){
   const text=JSON.stringify(view);
   expect(text).not.toContain('Evening celebration');
   for(const expected of ['Music is tonight','Early activity','Missing deadline'])expect(text).toContain(expected);
  }
  expect(brief.operationalView?.sections.at(-1)).toEqual(original.operationalView.sections.at(-1));
  expect(brief.generatedAt).toBe(stamp);
  expect(brief.publicationHistory).toEqual(original.publicationHistory);
  expect(documents.get(scope).state).toEqual(original);
  expect(mocks.read).toHaveBeenCalledTimes(1);
  expect(mocks.save).not.toHaveBeenCalled();
 });

 it('drops a prior-night readiness task even when it was the only event',async()=>{
  const {composeDailyBrief}=await import('@/domain/daily-brief-operational-view');
  const saved=documents.get(scope).state;
  saved.data.programming=[{id:'night',title:'Night show',start:'19:00',owner:'Lead',location:'Bar',
   readiness:{state:'NOT_READY',required:1,gaps:1,unassigned:1,readyBy:'2026-10-02T21:00:00.000Z'}}];
  saved.operationalView=composeDailyBrief(saved);
  expect(saved.operationalView.commitments).toContainEqual(expect.objectContaining({source:'EVENT_READINESS'}));
  const brief=await readPublishedDailyBrief(date);
  expect(brief?.data.programming).toEqual([]);
  expect(JSON.stringify(brief?.operationalView)).not.toContain('Night show');
  expect(JSON.stringify(brief?.operationalView)).toContain('No Activity or Event is published for today');
  expect(mocks.save).not.toHaveBeenCalled();
 });
});

it('flags a moved event and refreshes only the current schedule without editing the saved publication',async()=>{
 const saved=await republishDailyBrief(date,'Owner',stamp);
 const before=structuredClone(saved);
 const tools=documents.get('tools').state;
 tools.calendarEvents=[{id:'new',type:'EVENT',title:'New place on calendar',date,start:'20:00',end:'22:00',location:'Bar',status:'PUBLISHED',owner:'Lead'}];
 const current=await currentBriefProgramming(saved!);
 expect(current.calendarNotice).toContain('Schedule changed');
 expect(current.data.programming.map(e=>e.id)).toEqual(['new']);
 expect(JSON.stringify(current.operationalView?.sections)).toContain('New place on calendar');
 expect(saved).toEqual(before);
 expect(mocks.save).toHaveBeenCalledTimes(1);
});
