import {describe,expect,it,vi} from 'vitest';
import {dobDates,dobTotals,captureRate} from '@/domain/daily-dob';
import type {CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {dobDay,readDailyDob} from '@/server/daily-dob';
import {readCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {getSharedDocumentsRaw,readSharedDocumentFieldsMany} from '@/server/house-store';

vi.mock('@/server/house-store',()=>({getSharedDocumentsRaw:vi.fn(),readSharedDocumentFieldsMany:vi.fn(async()=>new Map())}));
vi.mock('@/server/cloudbeds-dob-coverage',()=>({readCurrentDobCoverage:vi.fn()}));
const date='2026-03-10';
const profile={guestID:'A',guestName:'Private name',reservationID:'r1',birthDate:'1999-01-01',status:'checked_in'};
const saved={schemaVersion:1,date,roster:{
  observedAt:'2026-03-11T05:55:00Z',quality:{status:'COMPLETE'},
  guests:[profile,profile,{...profile,guestID:'B',birthDate:null},{...profile,reservationID:'stayover',guestID:'C'}],
  evidence:{'g:A':'DOB_PRESENT','g:B':'DOB_ABSENT_CONFIRMED'}
}} as unknown as CloudbedsDobSnapshot;

describe('daily DOB capture',()=>{
  it('counts shared bookings by guest, deduplicates profiles and excludes stayovers',()=>{
    const row=dobDay(date,new Set(['r1']),saved);
    expect(row).toMatchObject({guests:2,captured:1,missing:1,unknown:0,partial:false});
    expect(JSON.stringify(row)).not.toMatch(/Private name|1999|r1/);
  });
  it('separates unresolved evidence and unmatched bookings from confirmed missing DOBs',()=>{
    const copy=structuredClone(saved);
    copy.roster.evidence={};
    const row=dobDay(date,new Set(['r1','other']),copy);
    expect(row).toMatchObject({captured:1,missing:0,unknown:1,unmatched:1,partial:true});
  });
  it('does not convert absent or stale records into zero capture',()=>{
    for(const source of [undefined,{...saved,date:'2026-03-09'},{...saved,roster:{...saved.roster,observedAt:'2026-03-09T14:00:00Z'}}]){
      const row=dobDay(date,new Set(['r1']),source);
      expect(captureRate(row.captured,row.guests)).toBe('—');
    }
    expect(captureRate(0,3)).toBe('0.0%');
  });
  it('uses the combined guest count rather than an average of daily percentages',()=>{
    const row=dobDay(date,new Set(['r1']),saved);
    const total=dobTotals([row,{...row,guests:3,captured:3,missing:0}]);
    expect(captureRate(total.captured,total.guests)).toBe('80.0%');
  });
  it('rejects invalid, reversed, future and excessive ranges',()=>{
    for(const start of ['2026-02-29','2026-03-12','2026-01-01'])expect(()=>dobDates(start,date,date)).toThrow();
    expect(()=>dobDates(date,'2026-03-11',date)).toThrow();
    expect(dobDates(date,date,date)).toEqual([date]);
  });
  it('matches actual check-in events in Mexico City and isolates property and dated roster',async()=>{
    const fixed=new Map([['cloudbeds-checkin-audit-v1',{state:{events:{
      r1:{reservationID:'r1',propertyID:'P',checkedInAt:'2026-03-11T05:30:00Z'},
      x:{reservationID:'stayover',propertyID:'other',checkedInAt:'2026-03-11T05:20:00Z'}
    }}}]]);
    const daily=new Map([['canonical:P:guest-dob-birthdays-2026-03-10-v1',{state:saved}]]);
    vi.mocked(getSharedDocumentsRaw).mockResolvedValueOnce(fixed as never).mockResolvedValueOnce(daily as never);
    const rows=await readDailyDob([date,'2026-03-11'],'P','2026-03-11');
    expect(rows[0].guests).toBe(0);
    expect(rows[1]).toMatchObject({guests:2,bookings:1,captured:1});
  });
});

const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const coverage={populationAsOf:date+'T13:00:00Z',expectedGuests:4,populationAvailable:true,
  dobCoverageStatus:'AVAILABLE',dobKnown:2,dobUnknown:2,dobIdentifiedMissing:1,dobUnresolved:1,
  coveragePct:50,populationComplete:false,sourceStatus:'PARTIAL',privateData:profile};
function brief(changes:Record<string,unknown>={}){
  const scope='daily-house-brief:'+date;
  vi.mocked(readSharedDocumentFieldsMany).mockResolvedValueOnce(new Map([[scope,{scope,revision:1,state:{
    version:1,date,'data.guests.date':date,'data.today.property.id':property,
    'data.guests.guestDataCoverage.dobCoverage':coverage,...changes
  }}]]) as never);
}
function audit(){
  vi.mocked(getSharedDocumentsRaw).mockResolvedValueOnce(new Map([['cloudbeds-checkin-audit-v1',{state:{events:{}}}]]) as never);
}
describe('daily in-house DOB',()=>{
  it('keeps stayovers on days without arrivals and projects only aggregate fields',async()=>{
    brief();audit();
    const [day]=await readDailyDob([date],property,'2026-03-11');
    expect(day.guests).toBe(0);
    expect(day.inHouse).toEqual({source:'BRIEF',observedAt:date+'T13:00:00.000Z',guests:4,captured:2,missing:1,unknown:1,partial:true});
    expect(JSON.stringify(day)).not.toMatch(/Private name|1999|r1/);
  });
  it('preserves the other column on independent read failures',async()=>{
    brief();vi.mocked(getSharedDocumentsRaw).mockRejectedValueOnce(Error('failed'));
    expect((await readDailyDob([date],property,'2026-03-11'))[0]).toMatchObject({auditUnavailable:true,inHouse:{guests:4}});
    vi.mocked(readSharedDocumentFieldsMany).mockRejectedValueOnce(Error('failed'));
    vi.mocked(getSharedDocumentsRaw).mockResolvedValueOnce(new Map<string,unknown>([
      ['cloudbeds-checkin-audit-v1',{state:{events:{x:{propertyID:property,reservationID:'r1',checkedInAt:saved.roster.observedAt}}}}],
      ['canonical:'+property+':guest-dob-current-v1',{state:saved}]
    ]) as never);
    expect((await readDailyDob([date],property,'2026-03-11'))[0]).toMatchObject({guests:2,captured:1,inHouse:null});
  });
  it('rejects another property, another local day, and inconsistent counts',async()=>{
    for(const changes of [{'data.today.property.id':'wrong'},{'data.guests.date':'2026-03-09'},
      {'data.guests.guestDataCoverage.dobCoverage':{...coverage,populationAsOf:date+'T01:00:00Z'}},
      {'data.guests.guestDataCoverage.dobCoverage':{...coverage,dobKnown:4}}]){
      brief(changes);audit();
      expect((await readDailyDob([date],property,'2026-03-11'))[0].inHouse).toBeNull();
    }
  });
  it('uses the latest valid current count today only, falling back to the dated brief if expired',async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date(date+'T20:00:00Z'));
    try{
      for(const [stamp,source] of [['19:59','CURRENT'],['14:00','BRIEF']]){
        brief();audit();
        vi.mocked(readCurrentDobCoverage).mockResolvedValueOnce({coverage:{...coverage,populationAsOf:date+'T'+stamp+':00Z'}} as never);
        const [today,previous]=await readDailyDob(['2026-03-09',date],property,date);
        expect(today.inHouse?.source).toBe(source);
        expect(previous.inHouse).toBeNull();
      }
    }finally{vi.useRealTimers();}
  });
});
