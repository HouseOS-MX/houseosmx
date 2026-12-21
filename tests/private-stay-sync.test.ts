import {beforeEach,describe,expect,it,vi} from 'vitest';
import {privatePostings,syncPrivateStayRates} from '@/server/private-stay-sync';
import {privateProperty,privateLedger,stayAdr,stayTotal} from '@/domain/private-stay-rate';

const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn(),dates:vi.fn(),read:vi.fn(),reports:vi.fn(),allowed:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:mocks.get,saveSharedDocument:mocks.save,savedAccommodationDates:mocks.dates}));
vi.mock('@/server/cloudbeds-collections',()=>({readConfirmedLedgerCollections:mocks.read}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:mocks.reports}));
vi.mock('@/server/cloudbeds-request',()=>({cloudbedsBudgetOpen:()=>true}));
vi.mock('@/server/live-source-policy',()=>({liveSourceRefreshAllowed:mocks.allowed}));

const today='2026-03-16',last='2026-03-15',prior='2026-03-14',scope='private-stay-charges-v1:'+privateProperty;
const now=Date.parse(today+'T14:00:00Z'),stamp=today+'T12:00:00Z';
const day=(date:string)=>'accommodation-report-v2-'+date+'-'+date;
const post=(id:number,amount:number)=>({id,amount,internalTransactionCode:'1000',description:'Room rate - Double Bed Private Ensuite'});
const rows=[post(1,1111.23),{...post(2,2200.67),description:'Room rate - Superior Double Bed Private Ensuite (Offer (non-refundable))'},
  {...post(3,-1000),internalTransactionCode:'1000A'},{...post(4,900),description:'Room rate - 4 bed dorm'},
  {...post(5,1500),routedFrom:'other'},{...post(6,250),internalTransactionCode:'1000V'}];
const report=(date:string)=>({
  sync:{scope:'canonical:'+privateProperty+':'+day(date),serviceDate:date,source:'CLOUDBEDS_FILTERED_REPORT_110',syncedAt:stamp},
  data:{asOf:stamp,propertyId:privateProperty,reportId:110,startDate:date,endDate:date,serviceState:'CLOSED',freshness:'CURRENT',
    completeness:'COMPLETE',schemaVersion:2,currency:'MXN',private:{roomsSold:2,sourceCapacity:6}}
});
const original={version:1,propertyId:privateProperty,basis:'CLOUDBEDS_1000_STAY_DATE',currency:'MXN',days:[['2026-03-13',1,180000]]};
beforeEach(()=>{
  vi.resetAllMocks();
  mocks.allowed.mockReturnValue(true);
  mocks.get.mockResolvedValue({scope,revision:7,state:original});
  mocks.save.mockResolvedValue({ok:true});
  mocks.dates.mockResolvedValue([last,prior,today,'2026-03-13']);
  mocks.read.mockResolvedValue({rows});
  mocks.reports.mockResolvedValue(new Map([[day(last),report(last)],[day(prior),report(prior)]]));
});
describe('Apapacho daily private pricing',()=>{
  it('uses service-date base charges only, even when a deduction exceeds a room rate',()=>{
    expect(privatePostings(rows,2)).toEqual({sold:2,cents:331190});
    expect(privatePostings(rows,3)).toBeNull();
    expect(privatePostings([rows[0],rows[0]],2)).toBeNull();
    expect(privatePostings(rows.map(r=>({...r,subSourceId:99})),2)).toBeNull();
    expect(privatePostings([post(3,-1)],1)).toBeNull();
    expect(stayAdr(privatePostings([],0))).toBeNull();
  });
  it('appends missing days with revision protection and saves only date, sold and cents',async()=>{
    expect(await syncPrivateStayRates(today,now)).toEqual({added:[last,prior],unconfirmed:[]});
    const state={...original,days:[...original.days,[prior,2,331190],[last,2,331190]]};
    expect(mocks.save).toHaveBeenCalledWith(scope,state,7,'houseos-cloudbeds-private-v1');
    const history=privateLedger(state,today)!;
    expect(stayAdr(stayTotal([...history.values()]))).toBe(1684.76);
    mocks.get.mockResolvedValue({scope,revision:8,state});
    await syncPrivateStayRates(today,now);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });
  it('keeps verified nights if another service date is unavailable',async()=>{
    mocks.read.mockRejectedValueOnce(Error('timeout'));
    expect(await syncPrivateStayRates(today,now)).toEqual({added:[prior],unconfirmed:[last]});
    expect(mocks.save.mock.calls[0][1].days).toEqual([...original.days,[prior,2,331190]]);
  });
  it('rejects open and mismatched nights',async()=>{
    const r=report(last);r.data.serviceState='OPEN';
    const p=report(prior);p.data.private.roomsSold=4;
    mocks.reports.mockResolvedValue(new Map([[day(last),r],[day(prior),p]]));
    expect((await syncPrivateStayRates(today,now))?.unconfirmed).toEqual([last,prior]);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('stays inside the scheduled producer after closing and refuses invalid history',async()=>{
    await syncPrivateStayRates(today,now-7200000);
    mocks.allowed.mockReturnValueOnce(false);
    await syncPrivateStayRates(today,now);
    expect(mocks.get).not.toHaveBeenCalled();
    mocks.get.mockResolvedValue({scope,revision:7,state:{}});
    await expect(syncPrivateStayRates(today,now)).rejects.toThrow('history');
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('never retries over a concurrent update',async()=>{
    mocks.save.mockResolvedValue({ok:false});
    await expect(syncPrivateStayRates(today,now)).rejects.toThrow('changed');
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
});
