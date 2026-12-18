import {describe,expect,it,vi} from 'vitest';
import {netPrivateRevpar,aggregateAccommodationPeriod,accommodationPerformanceValues,buildFilteredAccommodation} from '@/domain/accommodation-performance';
import {privateLedger,privateProperty,pricedAccommodation,stayAdr,stayTotal} from '@/domain/private-stay-rate';
import {compareRooms} from '@/app/tools/reports/house-scorecard/analysis';
import {accommodationOverviewMetrics,accommodationMoney} from '@/components/AccommodationPerformance';
import {savedStayLedger,stayScope} from '@/server/private-stay-rate';

const mocks=vi.hoisted(()=>({doc:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:mocks.doc}));
const a='2026-03-03',b='2026-03-04',today='2026-03-05';
const input={version:1,currency:'MXN',basis:'CLOUDBEDS_1000_STAY_DATE',propertyId:privateProperty,days:[[a,5,900001],[b,2,300000]]};
const ledger=privateLedger(input,today);
function raw(date=a,sold=5,net=1500){
  return buildFilteredAccommodation({scope:{startDate:date,endDate:date,propertyId:privateProperty,currency:'MXN'},
    serviceState:'CLOSED',asOf:today,retrievedAt:today,
    dorm:{revenue:1000,rate:200,soldAccommodations:5,sourceCapacity:10,occupancyPct:50},
    private:{revenue:net,rate:sold?net/sold:null,soldAccommodations:sold,sourceCapacity:6,occupancyPct:100*sold/6}});
}
describe('Private stay-night pricing',()=>{
  it('changes the read projection only, keeping net RevPAR, revenue, occupancy and dorm rates intact',()=>{
    const base=raw(),m=pricedAccommodation(base,ledger);
    expect(base.private.adr).toBe(300);
    expect(m.private).toMatchObject({revenue:1500,roomsSold:5,adr:1800});
    expect(accommodationPerformanceValues(m)).toMatchObject({privateAdr:1800,privateRevpar:1500,dormAbr:200});
    expect(netPrivateRevpar(m)).toBe(250);
    expect(m.private.occupancyPct).toBe(base.private.occupancyPct);
    const metrics=accommodationOverviewMetrics(m,a,'MXN');
    expect(metrics.find(v=>v.label==='Private ADR')?.value).toBe(accommodationMoney(1800,'MXN'));
    expect(metrics.find(v=>v.label==='Private RevPAR')?.meta).toContain('Before adjustments');
    expect(metrics.find(v=>v.label==='Private RevPAR')?.value).toBe(accommodationMoney(1500,'MXN'));
    expect(pricedAccommodation(raw(a,5,-1500),ledger).private.adr).toBe(1800);
  });
  it('rounds half-cent yields only after dividing the cent totals by available rooms',()=>{
    const m=pricedAccommodation(raw(a,5,6000.03),new Map([[a,{sold:5,cents:765003}]]));
    expect(accommodationPerformanceValues(m).privateRevpar).toBe(1275.01);
    expect(netPrivateRevpar(m)).toBe(1000.01);
  });
  it('weights periods by sold nights and keeps sub-cent precision until final display',()=>{
    const m=pricedAccommodation(raw(),ledger),n=pricedAccommodation(raw(b,2,1400),ledger);
    const period=aggregateAccommodationPeriod([m,n],a,b);
    expect(period.private).toMatchObject({adr:1714.29,revenue:2900,roomsSold:7});
    expect(pricedAccommodation({...raw(a,7,2900),endDate:b},ledger).private.adr).toBe(1714.29);
    const days=[m,n].map(v=>({date:v.startDate,rooms:[90],net:0,dob:null,privateStay:v.private.stay,
      mix:[v.dorm,v.private].map(r=>({sold:'roomsSold' in r?r.roomsSold:r.soldAccommodations,capacity:r.sourceCapacity,revenue:r.revenue}))}));
    expect(compareRooms(days).private.rate).toBeCloseTo(12000.01/7,8);
    expect(compareRooms(days).private.rev).toBeCloseTo(12000.01/12,8);
    expect(compareRooms(days).private.netRev).toBeCloseTo(2900/12);
    expect(compareRooms([days[0],{...days[1],privateStay:null}]).private.rev).toBeNull();
    expect(compareRooms([days[0],{...days[1],privateStay:null}]).private.rate).toBeNull();
    expect(aggregateAccommodationPeriod([m,raw(b,2,1400)],a,b).private.adr).toBeNull();
  });
  it('never falls back to net ADR when evidence is missing, unclosed or inconsistent',()=>{
    expect(stayAdr({sold:0,cents:0})).toBeNull();
    expect(stayAdr({sold:1,cents:0})).toBe(0);
    expect(stayTotal([{sold:0,cents:0},{sold:2,cents:10000}])).toEqual({sold:2,cents:10000});
    expect(pricedAccommodation(raw(),null).private.adr).toBeNull();
    expect(accommodationPerformanceValues(pricedAccommodation(raw(),null)).privateRevpar).toBeNull();
    expect(accommodationPerformanceValues(pricedAccommodation(raw(a,4),ledger)).privateRevpar).toBeNull();
    expect(accommodationPerformanceValues(pricedAccommodation(raw(a,0,0),new Map([[a,{sold:0,cents:0}]])))).toMatchObject({privateAdr:null,privateRevpar:0});
    expect(pricedAccommodation(raw(a,4),ledger).private.adr).toBeNull();
    expect(pricedAccommodation({...raw(),serviceState:'OPEN'},ledger).private.adr).toBeNull();
    for(const delta of [{version:2},{propertyId:'elsewhere'},{currency:'USD'},{basis:'net'},{days:[[a,2,1.3]]},
      {days:[[a,2,1],[a,2,1]]},{days:[[a,0,1]]},{days:[[today,1,1]]},{days:[[a,1,10,'unexpected']]}])
      expect(privateLedger({...input,...delta},today)).toBeNull();
  });
  it('checks private record scope and leaves other measures available on read failure',async()=>{
    mocks.doc.mockResolvedValueOnce({scope:stayScope,state:input}).mockResolvedValueOnce({scope:'elsewhere',state:input}).mockRejectedValueOnce(Error());
    expect(await savedStayLedger(today)).toEqual(ledger);
    expect(await savedStayLedger(today)).toBeNull();
    expect(await savedStayLedger(today)).toBeNull();
  });
});
