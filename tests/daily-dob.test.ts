import {describe,expect,it,vi} from 'vitest';
import {dobDates,dobTotals,captureRate} from '@/domain/daily-dob';
import type {CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {dobDay,readDailyDob} from '@/server/daily-dob';
import {getSharedDocumentsRaw} from '@/server/house-store';

vi.mock('@/server/house-store',()=>({getSharedDocumentsRaw:vi.fn()}));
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
