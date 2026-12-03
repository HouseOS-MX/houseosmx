import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),refresh:vi.fn(),horizon:vi.fn(),sources:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({readDailyBriefSnapshot:vi.fn(),refreshDailyBriefSnapshotFromFreshSources:mocks.refresh}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:mocks.horizon}));
vi.mock('@/server/cloudbeds-travel-party',()=>({getBirthdayPartyContexts:async()=>({})}));
vi.mock('@/server/preview-guest-fixtures',()=>({readPreviewBirthdayHorizon:async()=>null,readPreviewGuestConfig:async()=>null}));
vi.mock('@/server/daily-brief-source-read',()=>({readDailyBriefSources:mocks.sources}));
import {publishDailyBrief,republishDailyBrief,readPublishedDailyBrief,withCurrentDailyBriefExceptions} from '@/server/published-daily-house-brief';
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
