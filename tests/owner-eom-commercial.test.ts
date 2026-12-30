import {beforeEach,describe,expect,it,vi} from 'vitest';
import {buildFilteredAccommodation,type AccommodationPerformance} from '@/domain/accommodation-performance';
import {BAR_REPORT_PROPERTY as propertyId} from '@/domain/bar-performance-access';
import {buildDailyFinancialFact} from '@/domain/financial';
import {mxn,type EomContext,type EomSection} from '@/domain/owner-eom';
import {reportingDates} from '@/domain/reporting-period';
import {ownerCommercial} from '@/server/owner-eom-commercial';

const mocks=vi.hoisted(()=>({read:vi.fn(),ledger:vi.fn()}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:mocks.read}));
vi.mock('@/server/private-stay-rate',()=>({savedStayLedger:mocks.ledger}));

const from='2026-12-01',to='2026-12-31',dates=reportingDates(from,to);
const now=new Date('2027-01-03T19:00:00Z'),asOf='2027-01-02T15:00:00Z';
const ctx:EomContext={period:'2026-12',from,to,dates,now,role:'Owner',profile:{} as EomContext['profile'],userId:'example',
  nights:Promise.resolve(new Map([...dates.map(date=>[date,17000] as const),['2027-01-01',1000000]]))};
function fixture(date:string){
  const first=date===from;
  const fact=buildDailyFinancialFact({
    property:{id:propertyId,name:'Synthetic'},date,asOf,currency:'MXN',
    cloudbeds:{status:'LIVE',roomRevenue:first?1900:1300,totalRevenue:1000000,itemsAndServicesRevenue:500000,
      adjustments:null,occupancyPct:first?59:90,adr:10,revpar:5,message:'private source note'},
    parrot:{status:'LIVE',sourceState:'CLOSED',basis:'CLOSED_DAY_ARCHIVE',revenue:100.01,
      discounts:10,grossSales:110.01,orders:2,itemsSold:3,averageOrder:50.005,message:'private order details'}
  });
  const room=buildFilteredAccommodation({
    scope:{propertyId,currency:'MXN',startDate:date,endDate:date},serviceState:'CLOSED',asOf,retrievedAt:asOf,
    dorm:{revenue:first?900:300,soldAccommodations:first?3:2,sourceCapacity:first?3:4,rate:first?300:150,occupancyPct:first?100:50},
    private:{revenue:1000,soldAccommodations:1,sourceCapacity:2,rate:1000,occupancyPct:50}
  });
  return {fact,room};
}
const selected=new Map<string,ReturnType<typeof fixture>>();
let stays:Map<string,{sold:number;cents:number}>;
function metric(section:EomSection,label:string){
  return section.metrics.find(row=>row.label===label)!;
}
function record(domain:string,source:string,serviceDate:string,data:unknown){
  return {data,sync:{domain,scope:'canonical:'+propertyId+':'+domain,source,serviceDate,syncedAt:asOf}};
}
beforeEach(()=>{
  vi.resetAllMocks();
  selected.clear();
  for(const date of dates)selected.set(date,fixture(date));
  stays=new Map(dates.map(date=>[date,{sold:1,cents:120000}]));
  mocks.ledger.mockResolvedValue(stays);
  mocks.read.mockImplementation(async(keys:string[])=>{
    const docs=new Map();
    for(const key of keys){
      const date=key.slice(-10),entry=selected.get(date);
      if(!entry)continue;
      if(key==='financial-daily-'+date)docs.set(key,record(key,'CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS',date,entry.fact));
      if(key==='accommodation-report-v2-'+date+'-'+date)docs.set(key,record(key,'CLOUDBEDS_FILTERED_REPORT_110',date,entry.room));
    }
    return docs;
  });
});

describe('Owner EOM · commercial evidence',()=>{
  it('counts calendar revenue exactly once, with separate night goals and no out-of-month totals',async()=>{
    const [revenue,rooms,bar]=await ownerCommercial(ctx);
    expect(revenue.headline).toMatchObject({value:'MX$44,000.31',note:'31/31 closed dates'});
    expect(metric(revenue,'Accommodation').value).toBe('MX$40,900.00');
    expect(metric(revenue,'Net bar sales').value).toBe('MX$3,100.31');
    expect(bar.headline.value).toBe('MX$3,100.31');
    expect(metric(bar,'Finished checks').value).toBe('62');
    expect(metric(bar,'Units sold').value).toBe('93');
    expect(metric(bar,'Discounts').value).toBe('MX$310.00');
    expect(metric(bar,'Service-night sales')).toMatchObject({value:'MX$527,000.00',note:'Goal MX$551,000.00'});
    expect(bar.recommendations?.[0].impact).toContain('MX$24,000.00 below goal. The largest shortfall was MX$12,000.00 on 2026-12-26.');
    expect(rooms.headline).toMatchObject({value:'89.0%',note:expect.stringContaining('1 of 31')});
    expect(metric(rooms,'Dorm occupancy')).toMatchObject({value:'51.2%',note:'63 bed-nights sold'});
    expect(metric(rooms,'Average bed rate').value).toBe(mxn(9900/63));
    expect(metric(rooms,'Average room rate')).toMatchObject({value:mxn(1200),note:'MX$600.00 per available room'});
    expect(metric(rooms,'Room reconciliation')).toBeUndefined();
    expect(JSON.stringify([revenue,rooms,bar])).not.toMatch(/private source|private order|1,000,000|2027/);
    expect(mocks.read.mock.calls.flatMap(([keys])=>keys)).toHaveLength(94);
    for(const [keys,property] of mocks.read.mock.calls){
      expect(property).toBe(propertyId);
      expect(keys.length).toBeLessThanOrEqual(80);
      expect(keys.every((key:string)=>dates.includes(key.slice(-10)))).toBe(true);
    }
  });
  it('withholds partial room totals and private pricing without destroying independent bar or occupancy records',async()=>{
    selected.get(from)!.fact.sources.cloudbeds.status='PARTIAL';
    stays.delete(to);
    const [revenue,rooms,bar]=await ownerCommercial(ctx);
    expect(revenue.headline).toMatchObject({partial:true,note:'30/31 closed dates'});
    expect(metric(rooms,'Average room rate').partial).toBe(true);
    expect(metric(rooms,'Private occupancy').value).toBe('50.0%');
    expect(metric(rooms,'Dorm occupancy').value).toBe('51.2%');
    expect(rooms.headline.partial).toBe(true);
    expect(rooms.recommendations).toHaveLength(0);
    expect(bar.headline.value).toBe(mxn(3100.31));
  });
  it('keeps verified room revenue available when the POS close is provisional',async()=>{
    selected.get(to)!.fact.sources.parrot.sourceState='PROVISIONAL';
    const [revenue,,bar]=await ownerCommercial({...ctx,nights:Promise.resolve(new Map())});
    expect(revenue.headline.partial).toBe(true);
    expect(metric(revenue,'Accommodation').value).toBe(mxn(40900));
    expect(metric(revenue,'Net bar sales').partial).toBe(true);
    expect(metric(bar,'Nights at goal').partial).toBe(true);
    expect(metric(bar,'Average check').partial).toBe(true);
    expect(bar.recommendations).toHaveLength(0);
  });
  it('rejects conflicting totals and facts timestamped after their receipt',async()=>{
    selected.get(from)!.fact.revenue.houseRevenue=2000;
    selected.get(to)!.fact.asOf='2027-01-02T15:00:01Z';
    const [revenue]=await ownerCommercial(ctx);
    expect(revenue.headline).toMatchObject({partial:true,note:'29/31 closed dates'});
    expect(metric(revenue,'Accommodation').note).toBe('30/31 closed dates');
    expect(revenue.recommendations?.[0].evidence).toContain('29 of 31');
  });
  it('flags disagreement in category revenue without replacing the daily financial report',async()=>{
    selected.get(from)!.fact.revenue.roomRevenue=1901.13;
    selected.get(from)!.fact.revenue.houseRevenue=2001.14;
    const [revenue,rooms]=await ownerCommercial(ctx);
    expect(revenue.headline.value).toBe('MX$44,001.44');
    expect(metric(rooms,'Room reconciliation')).toMatchObject({partial:true,value:'MX$1.13'});
    expect(rooms.recommendations?.[0].evidence).toContain('MX$1.13 below');
  });
  it('withholds wrong-property and pre-close reports, and rejects mismatched private night counts',async()=>{
    selected.get(to)!.fact.property.id='other';
    selected.get(from)!.fact.asOf=from+'T23:59:59-06:00';
    stays.set(to,{sold:2,cents:20000});
    const [revenue,rooms]=await ownerCommercial(ctx);
    expect(revenue.headline.note).toBe('29/31 closed dates');
    expect(metric(rooms,'Average room rate').partial).toBe(true);
    selected.get(from)!.room.serviceState='OPEN';
    const [,partial]=await ownerCommercial(ctx);
    expect(metric(partial,'Dorm occupancy')).toMatchObject({partial:true,note:'30/31 daily room breakdowns'});
  });
  it('rejects future receipts, cross-currency totals and leaking the first date of the following month',async()=>{
    selected.get(from)!.fact.asOf='2027-01-04T00:00:00Z';
    selected.get(to)!.fact.currency='USD';
    const nights=new Map(await ctx.nights);
    nights.delete(to);
    const [revenue,,bar]=await ownerCommercial({...ctx,nights:Promise.resolve(nights)});
    expect(revenue.headline.note).toBe('29/31 closed dates');
    expect(bar.headline.note).toBe('29/31 closed dates');
    expect(metric(bar,'Service-night sales')).toMatchObject({partial:true,note:'30/31 verified nights'});
    expect(bar.recommendations).toHaveLength(0);
  });
  it('uses the saved occupancy source and the actual goal for each service night',async()=>{
    const key='reporting-'+from;
    const ordinary=mocks.read.getMockImplementation()!;
    mocks.read.mockImplementationOnce(async(keys:string[])=>{
      const docs=await ordinary(keys);
      docs.set(key,record(key,'CLOUDBEDS_REPORTING',from,{date:from,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{occupancyPct:90}}));
      return docs;
    });
    const nights=new Map(await ctx.nights);
    nights.set('2026-12-26',60000);
    const [,rooms,bar]=await ownerCommercial({...ctx,nights:Promise.resolve(nights)});
    expect(rooms.headline.value).toBe('90.0%');
    expect(metric(bar,'Nights at goal').value).toBe('26 / 31');
    expect(bar.recommendations).toHaveLength(0);
    expect(rooms.recommendations).toHaveLength(0);
  });
  it('can use an exact saved filtered month without daily category rows',async()=>{
    const m:AccommodationPerformance=fixture(from).room;
    m.endDate=to;
    m.coverage.days=31;
    m.private.roomsSold=31;
    m.private.sourceCapacity=62;
    const key='accommodation-report-v2-'+from+'-'+to;
    mocks.read.mockResolvedValueOnce(new Map()).mockResolvedValueOnce(new Map([[key,record(key,'CLOUDBEDS_FILTERED_REPORT_110',from,m)]]));
    const [,rooms]=await ownerCommercial(ctx);
    expect(metric(rooms,'Average room rate').value).toBe(mxn(1200));
    expect(rooms.headline.partial).toBe(true);
  });
  it('distinctly reports known zeros and unavailable feeds',async()=>{
    for(const {fact} of selected.values()){
      fact.revenue.barRevenue=0;
      fact.revenue.houseRevenue=fact.revenue.roomRevenue;
      fact.bar.orders=0;
    }
    const [revenue,,bar]=await ownerCommercial(ctx);
    expect(revenue.headline.value).toBe(mxn(40900));
    expect(bar.headline.value).toBe(mxn(0));
    expect(metric(bar,'Average check').partial).toBe(true);
    mocks.read.mockRejectedValue(Error('private source failure'));
    const sections=await ownerCommercial({...ctx,nights:Promise.reject(Error('private order failure'))});
    expect(sections.every(section=>section.headline.partial)).toBe(true);
    expect(JSON.stringify(sections)).not.toContain('failure');
  });
});
