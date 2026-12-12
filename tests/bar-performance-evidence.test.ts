import {beforeEach,afterEach,vi,it,expect} from 'vitest';
import {emptyBarDay,BAR_REPORT_PROPERTY} from '@/domain/bar-performance-report';
import {barPeriodSummary} from '@/domain/bar-performance-comparison';
import {parseAirportWeather,readAirportWeather} from '@/server/bar-regional-weather';
import {withSavedToolsContext} from '@/server/bar-performance-context';
import {savedBarGame} from '@/server/bar-performance-game';
const source=vi.hoisted(()=>({getSharedDocumentMetadata:vi.fn(),readWorldBarEventRows:vi.fn()}));
vi.mock('@/server/house-store',()=>source);
const night='2026-12-10',scope='world-at-bar:'+BAR_REPORT_PROPERTY;
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function event(revision:number,action:string,at:string,entryId=revision,effectiveAt=at){
 return {id:id(revision),occurred_at:at,payload_json:{version:1,gameId:id(1),revision,action,effectiveAt,commandHash:'test',country:'MX',entryId:id(entryId),actorName:'PRIVATE'}};
}
const open=event(1,'OPEN','2026-12-01T10:00:00Z'),a=event(2,'ADD','2026-12-10T13:00:00Z'),b=event(3,'ADD','2026-12-11T12:59:59Z'),undo=event(4,'UNDO','2026-12-11T13:00:00Z',2,a.occurred_at);
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-11T14:00:00Z'));
 source.getSharedDocumentMetadata.mockResolvedValue({scope,revision:4});
 source.readWorldBarEventRows.mockImplementation(async(property,q)=>{
  expect(property).toBe(BAR_REPORT_PROPERTY);
  if(q.revision===1||q.occurredBefore)return [open];
  if(q.from)return [undo];
  if(q.occurredFrom)return [undo];
  return [a,b];
 });
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.resetAllMocks()});
it('counts entries by service hour and applies later reversals without disclosing actors',async()=>{
 const [d]=await savedBarGame([emptyBarDay(night)]);
 expect(d.taps).toBe(1);expect(d.hours[0].taps).toBe(0);expect(d.hours[23]).toMatchObject({taps:1,teams:1});
 expect(d.gameTeams).toEqual([{code:'MX',taps:1}]);expect(JSON.stringify(d)).not.toContain('PRIVATE');
 expect(source.readWorldBarEventRows).toHaveBeenCalledWith(BAR_REPORT_PROPERTY,expect.objectContaining({throughRevision:3,afterRevision:1}));
});
it('leaves a gap, future end or missing document unknown',async()=>{
 source.readWorldBarEventRows.mockResolvedValueOnce([open]).mockResolvedValueOnce([open]).mockResolvedValueOnce([undo]).mockResolvedValueOnce([]).mockResolvedValueOnce([b]);
 expect((await savedBarGame([emptyBarDay(night)]))[0].taps).toBeNull();
 expect((await savedBarGame([emptyBarDay('2026-12-11')]))[0].taps).toBeNull();
 source.getSharedDocumentMetadata.mockResolvedValue(null);
 expect((await savedBarGame([emptyBarDay(night)]))[0].taps).toBeNull();
});
it('uses only shifts overlapping the service night and the exact published activity assignment',()=>{
 const shift={date:night,start:'19:30',end:'23:00',status:'PUBLISHED',function:'Bar',person:'Late'};
 const d=withSavedToolsContext(emptyBarDay(night),{scope:'tools',updatedBy:'',updatedAt:'',revision:1,state:{
 scheduleAssignments:[shift,{...shift,date:'2026-12-11',start:'07:00',person:'Tomorrow'},{...shift,person:'Host',activityId:'a',function:'Activities'},{...shift,person:'Private',activityId:'a',status:'DRAFT'}],
 calendarEvents:[{id:'a',title:'Activity',type:'ACTIVITY',status:'PUBLISHED',date:night}],eventPlans:[]}});
 expect(d.roster?.map(r=>r.person)).toEqual(['Late']);expect(d.events?.[0].lead).toBe('Host');
});
it('does not divide by zero or incomplete guest counts',()=>{
 const summary=(guests:number|null)=>barPeriodSummary({days:[{...emptyBarDay(night),net:100,guests}]} as Parameters<typeof barPeriodSummary>[0]);
 expect(summary(4).salesPerGuest).toBe(25);expect(summary(null).salesPerGuest).toBeNull();expect(summary(0).salesPerGuest).toBeNull();
});
it('reads only the public airport and selected dates, respecting CDMX and missing temperatures',async()=>{
 const csv='station,valid,tmpc,sknt,wxcodes\nMMMX,2026-12-10 12:59,24,1,M\nMMMX,2026-12-11 00:00,20,5,M\nMMMX,2026-12-11 00:23,22,6,M\nMMMX,2026-12-11 12:59,M,M,M\nMMMX,2026-12-11 13:00,99,1,M';
 const fetcher=vi.fn().mockResolvedValue(new Response(csv));vi.stubGlobal('fetch',fetcher);
 const result=await readAirportWeather(night,night);
 expect(Object.keys(result)).toEqual(['2026-12-10T18','2026-12-11T06']);expect(result['2026-12-10T18']).toMatchObject({tempC:21,reports:2});expect(result['2026-12-11T06'].tempC).toBeNull();
 expect(fetcher.mock.calls[0][0]).toContain('station=MMMX');expect(fetcher.mock.calls[0][0]).not.toContain(BAR_REPORT_PROPERTY);
 expect(()=>parseAirportWeather('no',night,night)).toThrow();
});
