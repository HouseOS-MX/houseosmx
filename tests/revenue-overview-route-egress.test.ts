import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultCommercialWave1Policy} from '@/domain/commercial-wave1';
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {overviewAccommodation} from './helpers/overview-accommodation-fixture';
import {createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {SourceFeedback} from '@/components/LoadingFeedback';
import {useOverviewSource,type OverviewSourceControl} from '@/lib/use-overview-source';

// Only the storage and authenticated identity boundaries are replaced. The
// routes, models, canonical readers and provider helpers below are real.
const f=vi.hoisted(()=>{
  vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-isolated-key');vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-isolated-key');
  return{documents:new Map<string,any>(),reads:vi.fn(),writes:vi.fn(),network:vi.fn(),signedIn:true,allowed:true,storageFailed:false,expectedNetwork:0};
});
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-session'})})}));
vi.mock('@/server/house-store',async original=>({...await original<typeof import('@/server/house-store')>(),
  sessionUser:async()=>f.signedIn?{id:'isolated-owner',displayName:'Synthetic Owner',role:'Owner',active:true}:null,
  getSharedDocument:async(scope:string)=>f.reads(scope),
  getSharedDocumentsRaw:async(scopes:string[])=>new Map((await Promise.all(scopes.map(async scope=>[scope,await f.reads(scope)] as const))).filter(([,row])=>row)),
  readSharedDocumentFields:async(scope:string,fields:string[])=>{const row=await f.reads(scope);return row?{...row,state:Object.fromEntries(fields.map(key=>[key,row.state[key]]))}:null},
  saveSharedDocument:f.writes,
}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:async()=>f.allowed,permissionDenied:()=>Response.json({ok:false,error:'Access denied.'},{status:403,headers:{'cache-control':'no-store'}})}));
vi.mock('@/server/data-access',()=>({revenueStrategyReadPermissions:['REVENUE_STRATEGY_VIEW'],authorizeDataAccess:async()=>!f.signedIn?{response:Response.json({ok:false},{status:401})}:!f.allowed?{response:Response.json({ok:false},{status:403})}:{user:{id:'isolated-owner'},profile:{permissions:'ALL'}}}));

import {GET as financialHealth} from '@/app/api/commercial/financial-health/route';
import {GET as revenueStrategy} from '@/app/api/revenue/opportunities/route';
import {GET as management} from '@/app/api/integrations/cloudbeds/management/route';
import {GET as finance} from '@/app/api/integrations/cloudbeds/finance/route';
import {GET as accommodation} from '@/app/api/reports/accommodation-performance/route';
import {GET as financialPulse} from '@/app/api/operations/overview-financial-pulse/route';
import {GET as guestIntelligence} from '@/app/api/integrations/cloudbeds/guest-intelligence/route';
import {revenueDefinitionKey,revenueStandardSeed} from '@/server/revenue-strategy';
import {withLiveSourceRefresh,liveSourceRefreshAllowed} from '@/server/live-source-policy';
import {cloudbedsFetch,withCloudbedsRequestBudget} from '@/server/cloudbeds-request';

const property='8335835769864192',date='2026-11-14',now='2026-11-14T18:00:00.000Z';
const scope=(domain:string)=>`canonical:${property}:${domain}`;
function document(key:string,state:unknown){f.documents.set(key,{scope:key,state,revision:7,updatedAt:now,updatedBy:'Synthetic source'});}
function canonical(domain:string,data:unknown){document(scope(domain),{schemaVersion:1,domain,source:'SYNTHETIC_SAVED',propertyId:property,syncedAt:now,serviceDate:date,attempts:1,data});}
function seed(){
  const tools=withApapachoLivePolicy({standards:[revenueStandardSeed()],calendarEvents:[]});
  document('tools',tools);document(`commercial-wave1:${property}`,{...defaultCommercialWave1Policy(now),status:'PUBLISHED'});
  const report={ok:true,date,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',propertyId:property,today:{roomRevenue:900,totalRevenue:1000,adr:120,revpar:60},monthToDate:{roomRevenue:600000,totalRevenue:650000,adr:120,revpar:60}};
  const model={ok:true,asOf:now,currency:'MXN',today:{date,roomRevenue:900,totalRevenue:1000,adr:120,revpar:60},yesterday:{date:'2026-11-13'},monthToDate:report.monthToDate,forward14:[]};
  canonical('management',model);canonical(`reporting-${date}`,report);canonical('finance-today',{ok:true,date,asOf:now,property:{id:property},financial:{currency:'MXN',collected:70},revenueReporting:report});
  canonical('revenue-strategy-inputs-v1',{schemaVersion:1,propertyId:property,date,asOf:now,management:model,revenueDefinitionKey:revenueDefinitionKey(tools),
    revenue:{ok:true,status:'LIVE',asOf:now,date,propertyId:property,policy:null,source:{},coverage:{},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:[]},
    weekTotal:6000,priorDayReport:null,priorComparableResult:null,priorFullResult:null,privateRooms:null,history:{schemaVersion:1,snapshots:[]},coverage:{privateRooms:'UNAVAILABLE'},sourceConfirmations:{management:now,forwardDemand:now,privateRooms:null}});
  for(const day of [date,'2026-11-13'])canonical(`accommodation-report-v2-${day}-${day}`,{...overviewAccommodation(day),asOf:now,retrievedAt:now,serviceState:day===date?'OPEN':'CLOSED'});
}
const endpoints=[
  {name:'Revenue Financial Health',read:()=>financialHealth(),success:200,missing:502},
  {name:'Revenue opportunities',read:()=>revenueStrategy(),success:200,missing:503},
  {name:'Overview management',read:()=>management(),success:200,missing:502},
  {name:'Overview historical management projection',read:()=>management(new Request('https://isolated.invalid/api/integrations/cloudbeds/management?view=overview')),success:200,missing:200},
  {name:'Overview finance',read:()=>finance(),success:200,missing:502},
  {name:'Overview accommodation',read:()=>accommodation(),success:200,missing:200},
  {name:'Overview bed financial pulse',read:()=>financialPulse(new Request('https://isolated.invalid/api/operations/overview-financial-pulse?section=bed')),success:200,missing:200},
  {name:'Overview retained bed financial pulse',read:()=>financialPulse(new Request('https://isolated.invalid/api/operations/overview-financial-pulse?section=bed&view=retained')),success:200,missing:200},
];
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(now));
  for(const name of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_PREVIEW_ISOLATED','VERCEL'])vi.stubEnv(name,'');
  vi.stubEnv('CLOUDBEDS_API_KEY','synthetic-isolated-key');vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-isolated-key');
  f.documents.clear();f.signedIn=true;f.allowed=true;f.storageFailed=false;f.expectedNetwork=0;
  f.reads.mockReset().mockImplementation(async(key:string)=>{if(f.storageFailed)throw Error('Isolated saved-storage outage');return structuredClone(f.documents.get(key)??null)});
  f.writes.mockReset().mockImplementation(()=>{throw Error('No reader may write')});
  f.network.mockReset().mockImplementation(()=>{throw Error('No request may escape isolated saved storage')});vi.stubGlobal('fetch',f.network);seed();
});
afterEach(()=>{expect(f.network).toHaveBeenCalledTimes(f.expectedNetwork);expect(f.writes).not.toHaveBeenCalled();vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});

for(const endpoint of endpoints){
  it(`${endpoint.name}: opening, retry and reopening execute the actual saved route without any provider egress`,async()=>{
    const bodies=[];for(let attempt=0;attempt<3;attempt++){
      const response=await endpoint.read();expect(response!.status).toBe(endpoint.success);expect(response!.headers.get('cache-control')).toBe('no-store');bodies.push(await response!.json());
    }
    expect(bodies[1]).toEqual(bodies[0]);expect(bodies[2]).toEqual(bodies[0]);expect(f.reads).toHaveBeenCalled();
    if(endpoint.name==='Revenue Financial Health')expect(bodies[0]).toMatchObject({asOf:now,bedHealth:{actualMTD:600000}});
    if(endpoint.name==='Overview bed financial pulse')expect(bodies[0].bed.periods.find((p:any)=>p.key==='TODAY')).toMatchObject({amount:900});
  });
  it.each(['missing','expired','storage-unavailable'] as const)(`${endpoint.name}: %s never causes a retry to fall back to Cloudbeds`,async state=>{
    if(state==='missing')for(const key of f.documents.keys())if(key.startsWith('canonical:'))f.documents.delete(key);
    if(state==='expired')vi.setSystemTime(new Date('2026-11-16T18:00:00.000Z'));
    if(state==='storage-unavailable')f.storageFailed=true;
    for(let attempt=0;attempt<3;attempt++){const response=await endpoint.read();expect(response!.status).toBeGreaterThanOrEqual(200);const body=await response!.json();
      if(state==='missing')expect(response!.status).toBe(endpoint.missing);
      if(endpoint.name.startsWith('Revenue')||endpoint.name==='Overview management'||endpoint.name==='Overview finance')expect(body.ok).toBe(false);
      if(endpoint.name==='Overview historical management projection'&&state!=='storage-unavailable'){expect(body.yesterday.totalRevenue).toBeNull();expect(body.historicalRevenue.totalRevenue.state).toBe('UNAVAILABLE');}
      if(endpoint.name==='Overview accommodation'&&state!=='storage-unavailable')expect(body.today).toMatchObject({freshness:'UNAVAILABLE',dorm:{revenue:null},private:{revenue:null}});
      if(endpoint.name.includes('bed financial pulse'))expect(body.bed.periods).toEqual([]);
    }
  });
  it.each([401,403])(`${endpoint.name}: authorization denial %i reads no saved or provider data`,async status=>{
    f.signedIn=status!==401;f.allowed=false;const response=await endpoint.read();expect(response!.status).toBe(status);expect(f.reads).not.toHaveBeenCalled();
  });
}

it('a simultaneous scheduled producer cannot lend its authority or provider work to opening and retrying saved routes',async()=>{
  let release!:()=>void,started!:()=>void;
  const entered=new Promise<void>(resolve=>{started=resolve}),gate=new Promise<void>(resolve=>{release=resolve});
  f.expectedNetwork=1;f.network.mockImplementationOnce(async()=>{started();await gate;return Response.json({success:true,data:[]})});
  const producer=withLiveSourceRefresh(property,'CLOUDBEDS',()=>withCloudbedsRequestBudget(()=>cloudbedsFetch(new URL(`https://api.cloudbeds.com/api/v1.2/getDashboard?propertyID=${property}`),{headers:{'x-api-key':'synthetic-isolated-key'}})));
  await entered;
  try{
    expect(liveSourceRefreshAllowed('CLOUDBEDS',property)).toBe(false);
    for(let attempt=0;attempt<2;attempt++)await Promise.all(endpoints.map(async endpoint=>expect((await endpoint.read())!.status).toBe(endpoint.success)));
    expect(f.network).toHaveBeenCalledTimes(1);
  }finally{release();await producer;}
});

it.each([
  {name:'Overview finance',url:'/api/integrations/cloudbeds/finance',read:finance},
  {name:'Overview accommodation',url:'/api/reports/accommodation-performance',read:accommodation},
])('$name: the actual accessible Retry control recovers through its saved route, then reopening reads it again',async endpoint=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:()=>1,clearInterval:()=>{}});
  const httpReads=vi.fn(async(url:string,init?:RequestInit)=>{
    if(url!==endpoint.url)return f.network(url,init);
    expect(init?.method).toBeUndefined();expect(init?.cache).toBe('no-store');return endpoint.read();
  });
  vi.stubGlobal('fetch',httpReads);
  let latest!:OverviewSourceControl<unknown>,tree:ReactTestRenderer|undefined;
  function Probe(){latest=useOverviewSource({key:`isolated-${endpoint.name}`,url:endpoint.url,refreshMs:300_000});return createElement(SourceFeedback,{source:latest,label:endpoint.name});}
  try{
    f.storageFailed=true;await act(async()=>{tree=create(createElement(Probe))});
    expect(latest.latestAttempt).toBe('FAILED');const retry=tree!.root.findByType('button');expect(retry.children).toContain('Retry');expect(retry.props.type).toBe('button');
    f.storageFailed=false;await act(async()=>{retry.props.onClick()});
    expect(latest.latestAttempt).toBe('SUCCESS');expect(latest.loading).toBe(false);expect(httpReads).toHaveBeenCalledTimes(2);
    expect(f.network).not.toHaveBeenCalled();expect(f.writes).not.toHaveBeenCalled();
    await act(async()=>tree!.unmount());tree=undefined;
    await act(async()=>{tree=create(createElement(Probe))});expect(latest.latestAttempt).toBe('SUCCESS');expect(httpReads).toHaveBeenCalledTimes(3);
  }finally{if(tree)await act(async()=>tree!.unmount());}
});

it.each(['','?view=retained','?view=retained&projection=country-context'])('Overview guest-source opening and retry %s never replace unavailable saved evidence with provider work',async query=>{
  for(let attempt=0;attempt<3;attempt++){
    const response=await guestIntelligence(new Request(`https://isolated.invalid/api/integrations/cloudbeds/guest-intelligence${query}`));
    expect([404,502]).toContain(response.status);expect((await response.json()).ok).toBe(false);
  }
});
