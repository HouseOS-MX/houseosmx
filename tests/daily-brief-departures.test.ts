import {beforeEach,describe,expect,it,vi} from 'vitest';
import {composeDailyBrief} from '@/domain/daily-brief-operational-view';
import {frontDeskDailyBrief} from '@/domain/front-desk-daily-brief';
import {currentBriefBirthdays,type PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';

const read=vi.hoisted(()=>vi.fn());
vi.mock('@/server/canonical-data',()=>({readCanonicalData:read}));
const date='2026-01-02', asOf=date+'T15:00:00Z',property={id:process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'};
const stay={guestID:'one',reservationID:'out',guestName:'Example Departed',checkIn:'2026-01-01',checkOut:date,status:'checked_in',birthdayInDays:0};
function publication(status='checked_in'){
 const row={...stay,status},other={...stay,guestID:'two',reservationID:'other',guestName:'Another Present'};
 return {version:1,date,briefTime:'07:00',generatedAt:date+'T13:00:00Z',sourceSnapshotGeneratedAt:date+'T12:55:00Z',
  operationalView:{version:1,sections:[{title:'Other section',paragraphs:['Saved']},{title:'Guest moments.',paragraphs:['Example Departed']}],successConditions:[],commitments:[]},
  data:{today:{property,counts:{},inHouse:[stay,other]},guestMoments:{'out:one':{...row,kind:'BIRTHDAY',birthdayDate:date,sourceFacts:row}},
   guests:{ok:true,date,upcomingBirthdays:[row,other],birthdayPlanning:{'out:one':{}},guestDataCoverage:{dobCoverageStatus:'AVAILABLE',dobUnknown:0}},
   programming:[],turnover:null,coverage:[],exceptions:[]}} as unknown as PublishedDailyHouseBrief;
}
function saved(extra:object={}){
 return {sync:{syncedAt:asOf},data:{ok:true,asOf,source:'cloudbeds',property,date,inHouse:[],arrivals:[],departures:[{...stay,status:'checked_out'}],...extra}};
}
beforeEach(()=>read.mockReset());
describe('Daily Brief birthday departures',()=>{
 it('excludes a recorded checkout at publication even when a stale in-house record and birthday plan remain',async()=>{
  const brief=publication('checked_out');
  expect(JSON.stringify(composeDailyBrief(brief))).not.toContain('Example Departed');
  read.mockRejectedValueOnce(new Error('Unavailable'));
  const current=await currentBriefBirthdays(brief);
  expect(current.data.guests?.birthdayPlanning).toEqual({});
  expect(current.data.guestMoments).toEqual({});
  expect(JSON.stringify(current.operationalView)).not.toContain('Example Departed');
 });
 it('suppresses a later checkout in the management and desk views without republishing',async()=>{
  const brief=publication(),before=JSON.stringify(brief);
  read.mockResolvedValueOnce(saved());
  const current=await currentBriefBirthdays(brief);
  for(const view of [current.operationalView,frontDeskDailyBrief(current,true)]){
   expect(JSON.stringify(view)).not.toContain('Example Departed');
   expect(JSON.stringify(view)).toContain('Another Present');
  }
  expect(current.operationalView?.sections[0]).toEqual(brief.operationalView?.sections[0]);
  expect(JSON.stringify(brief)).toBe(before);
 });
 it.each([undefined,saved({departures:[]}),saved({departures:[stay]}),saved({departures:[{...stay,reservationID:'same-name',status:'checked_out'}]}),saved({date:'2026-01-01'}),saved({property:{id:'other'}}),saved({asOf:date+'T11:00:00Z'})])('keeps scheduled same-day departures until confirmed %#',async record=>{
  const brief=publication();
  read.mockResolvedValueOnce(record);
  expect(await currentBriefBirthdays(brief)).toBe(brief);
 });
});
