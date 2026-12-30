import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {monthDates,summarizeBusinessPnl,summarizeExpenses,type ExpenseRow} from '@/domain/accounting-expenses';
import {masterAccessProfile,rolePermissions} from '@/config/access/permissions';
import {BAR_REPORT_PROPERTY as property} from '@/domain/bar-performance-access';
import {canReadOwnerEom} from '@/domain/owner-eom-access';

const db=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),read:vi.fn(),archive:vi.fn(),write:vi.fn(),
  commercial:vi.fn(),operations:vi.fn(),events:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:db.user,readSharedDocumentFields:db.read,saveSharedDocument:db.write}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:db.profile}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:db.archive}));
vi.mock('@/server/owner-eom-commercial',()=>({ownerCommercial:db.commercial}));
vi.mock('@/server/owner-eom-operations',()=>({ownerOperations:db.operations}));
vi.mock('@/server/owner-eom-events',()=>({ownerEvents:db.events}));
import {GET} from '@/app/api/reports/owner-eom/route';

const read=(query='')=>GET(new Request('https://houseos.invalid/api/reports/owner-eom'+query));
const scope='accounting-expenses:'+property;
const doc=(reports:unknown)=>({scope,state:{schemaVersion:1,propertyId:property,reports}});
function saved(period='2026-11',version=1,status='CLOSED'){
  const dates=monthDates(period,'2027-01-02');
  const generatedAt='2027-01-02T18:00:00Z';
  const base={revision:1,reference:'private-invoice',supplier:'private-name',amount:800,currency:'MXN',
    treatment:'PNL_COST',expenseDate:period+'-01',source:'ACCOUNTING'};
  const rows=[
    {...base,id:'a',category:{level1:'Rent',level2:'Lease Mortgage Payments',level3:'Monthly Rent Payment'}},
    {...base,id:'b',barPurchaseId:'b',amount:100,source:'BAR_PURCHASE',category:null},
    {...base,id:'c',amount:400,treatment:'INVENTORY',category:null},
  ] as ExpenseRow[];
  const days=dates.map(date=>({date,amount:110,revision:1,confirmedAt:generatedAt}));
  return {id:'ACCOUNTING-'+property+'-'+period,version,status,generatedAt,actor:{name:'private-name'},reason:'private-close',
    summary:summarizeExpenses(rows,period,'MXN',days),
    businessPnl:summarizeBusinessPnl(rows,'MXN',dates.map(date=>({date,hostel:100,bar:10}))),
    completeness:{income:true,expenses:true,inventoryAndOtherCosts:true}};
}
beforeEach(()=>{
  vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(new Date('2027-01-03T11:00:00Z'));
  db.user.mockResolvedValue({role:'Owner',id:'owner1',active:true});
  db.profile.mockResolvedValue(masterAccessProfile);
  db.read.mockResolvedValue(doc({'2026-11':[saved()]}));
  db.archive.mockResolvedValue(new Map());
  db.commercial.mockResolvedValue([]);db.events.mockResolvedValue([]);db.operations.mockResolvedValue([]);
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();expect(db.write).not.toHaveBeenCalled()});

describe('Owner EOM access and calendar',()=>{
  it('requires active owner, property, Reports and financial rights before reading any data',async()=>{
    db.user.mockResolvedValueOnce(null).mockResolvedValueOnce({role:'Owner',active:false}).mockResolvedValueOnce({role:'General Manager',active:true});
    for(const code of [401,401,403])expect((await read()).status).toBe(code);
    expect(canReadOwnerEom('Owner',{...masterAccessProfile,permissions:rolePermissions.Owner})).toBe(true);
    for(const restriction of [{properties:['different']},{permissions:['TOOLS_REPORTS']},{frontDeskOnly:true},
      {permissions:rolePermissions.Owner.filter(p=>p!=='MONEY_CONTROL')}]){
      db.profile.mockResolvedValueOnce({...masterAccessProfile,...restriction});
      expect((await read()).status).toBe(403);
    }
    vi.stubEnv('CLOUDBEDS_PROPERTY_ID','other');
    expect((await read()).status).toBe(403);
    vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);vi.stubEnv('HOUSEOS_PROPERTY_CURRENCY','USD');
    expect((await read()).status).toBe(403);
    expect(db.read).not.toHaveBeenCalled();
  });
  it('rejects future, current and multi-period queries, including before midnight CDMX',async()=>{
    vi.setSystemTime(new Date('2027-01-01T05:59:59Z'));
    for(const q of ['?period=2026-12','?period=2027-01','?period=2026-10&period=2026-09','?period=2025-13',
        '?period=2026-1','?period=','?range=year','?period=2026-10&forecast=1']){
      expect((await read(q)).status).toBe(400);
    }
    expect(db.read).not.toHaveBeenCalled();
  });
  it('uses the latest eligible closed month only, omitting reopened periods and pending reports',async()=>{
    db.read.mockResolvedValue(doc({
      '2026-11':[saved('2026-11',1,'PROVISIONAL'),saved('2026-11',2)],
      '2026-12':[saved('2026-12'),saved('2026-12',2,'PROVISIONAL')],
      '2026-10':[saved('2026-10')],'2026-09':[saved('2026-09',1,'PROVISIONAL')],
    }));
    const r=await read();
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toContain('no-store');
    expect(r.headers.get('Vary')).toBe('Cookie');
    const data=await r.json();
    expect(data.periods).toEqual(['2026-11','2026-10']);
    expect(data.report).toMatchObject({period:'2026-11',version:2});
    expect(JSON.stringify(data)).not.toMatch(/private-|2026-12|2026-09|supplier|operationId/);
    expect(db.archive).toHaveBeenCalledWith('2026-11-01','2026-12-01',true);
    for(const method of [db.commercial,db.operations,db.events]){
      expect(method.mock.calls[0][0]).toMatchObject({userId:'owner1',period:'2026-11',from:'2026-11-01',to:'2026-11-30'});
    }
    expect((await (await read('?period=2026-10')).json()).report.period).toBe('2026-10');
    expect((await (await read('?period=2026-12')).json()).report).toBeNull();
    expect(db.commercial).toHaveBeenCalledTimes(2);
  });
  it('has a distinct empty state, with no silent fallback to a provisional month',async()=>{
    db.read.mockResolvedValueOnce(null).mockResolvedValueOnce(doc({'2026-10':[saved('2026-10',1,'PROVISIONAL')]}));
    for(let i=0;i<2;i++)expect(await (await read()).json()).toEqual({ok:true,report:null,periods:[]});
    expect(db.archive).not.toHaveBeenCalled();
    expect(db.events).not.toHaveBeenCalled();
  });
  it('uses the whole leap month and reports gaps when supplemental evidence fails',async()=>{
    db.read.mockResolvedValue(doc({'2024-02':[saved('2024-02')]}));
    db.events.mockRejectedValue(Error('private-error'));db.archive.mockRejectedValue(Error('private-error'));
    const data=await (await read('?period=2024-02')).json();
    expect(db.commercial.mock.calls[0][0].dates).toHaveLength(29);
    expect(data.report.sections).toHaveLength(8);
    expect(data.report.sections.find((s:{id:string})=>s.id==='events').headline.value).toBe('Unavailable');
    expect(JSON.stringify(data)).not.toMatch(/private-error/);
  });
});
describe('Saved accounting close',()=>{
  it('uses only recorded P&L costs, excluding inventory, and reconciles the business split',async()=>{
    const report=(await (await read()).json()).report;
    const profit=report.sections.find((r:{id:string})=>r.id==='profit');
    expect(profit.headline.value).toBe('MX$2,400.00');
    expect(profit.metrics).toEqual(expect.arrayContaining([
      expect.objectContaining({label:'P&L income',value:'MX$3,300.00'}),
      expect.objectContaining({label:'P&L costs',value:'MX$900.00'}),
      expect.objectContaining({label:'Rent',value:'MX$800.00'}),
      expect.objectContaining({label:'Bar result',value:'MX$200.00'}),
      expect.objectContaining({label:'Hostel result',value:'MX$2,200.00'}),
      expect.objectContaining({label:'Recorded margin',value:'72.7%'}),
    ]));
    expect(profit.recommendations[0]).toMatchObject({finding:expect.any(String),evidence:expect.stringContaining('MX$100.00'),impact:expect.any(String),action:expect.any(String)});
  });
  it('refuses to leak stale results when accounting reopens during a read',async()=>{
    db.read.mockResolvedValueOnce(doc({'2026-11':[saved()]})).mockResolvedValueOnce(doc({'2026-11':[saved(),saved('2026-11',2,'PROVISIONAL')]}));
    expect((await read()).status).toBe(503);
  });
  it('withholds malformed, incomplete or incoherent closes',async()=>{
    for(const corrupt of [
      (r:ReturnType<typeof saved>)=>{r.summary.income.days.pop()},
      (r:ReturnType<typeof saved>)=>{r.summary.income.days[0].confirmedAt=null},
      (r:ReturnType<typeof saved>)=>{r.summary.income.days[0].confirmedAt='2026-11-01T22:00:00Z'},
      (r:ReturnType<typeof saved>)=>{r.summary.income.days[0].confirmedAt='2027-01-02T18:00:01Z'},
      (r:ReturnType<typeof saved>)=>{r.summary.rows[0].barPurchaseId='b'},
      (r:ReturnType<typeof saved>)=>{r.summary.rows[0].id='b'},
      (r:ReturnType<typeof saved>)=>{r.summary.rows[1].barPurchaseId='a'},
      (r:ReturnType<typeof saved>)=>{r.summary.rows[0].expenseDate='2026-10-12'},
      (r:ReturnType<typeof saved>)=>{r.summary.provisionalResult=9999},
      (r:ReturnType<typeof saved>)=>{r.summary.rows[0].amount=123},
      (r:ReturnType<typeof saved>)=>{r.businessPnl.BAR.income=999},
      (r:ReturnType<typeof saved>)=>{r.completeness.expenses=false},
      (r:ReturnType<typeof saved>)=>{r.id='wrong'},
    ]){
      const report=saved();corrupt(report);db.read.mockResolvedValueOnce(doc({'2026-11':[report]}));
      expect((await read()).status).toBe(503);
    }
    expect(db.commercial).not.toHaveBeenCalled();
  });
});
