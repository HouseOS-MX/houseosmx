import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({document:null as any,fail:false,reads:vi.fn(),writes:vi.fn(),fetch:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:f.reads,saveSharedDocument:f.writes,getSharedDocumentsRaw:vi.fn()}));
import {getCanonicalCloudbedsFinance,getCanonicalCloudbedsBusiness,getCanonicalCloudbedsReporting} from '@/server/cloudbeds-sync';
import {getCanonicalCloudbedsManagement} from '@/server/cloudbeds-management';
const property='8335835769864192',date='2026-11-14',now='2026-11-14T18:00:00Z';
const sources=[
 {domain:'finance-today',read:()=>getCanonicalCloudbedsFinance(true),retentionMinutes:30},
 {domain:'business-mtd',read:()=>getCanonicalCloudbedsBusiness(true),retentionMinutes:60},
 {domain:`reporting-${date}`,read:()=>getCanonicalCloudbedsReporting(date,true),retentionMinutes:24*60},
 {domain:'management',read:()=>getCanonicalCloudbedsManagement(true),retentionMinutes:30},
];
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(now));f.document=null;f.fail=false;f.reads.mockReset().mockImplementation(async()=>{if(f.fail)throw Error('Synthetic saved-store failure');return structuredClone(f.document)});f.writes.mockReset().mockImplementation(()=>{throw Error('Reader attempted a write')});f.fetch.mockReset().mockImplementation(()=>{throw Error('Reader attempted a provider call')});vi.stubGlobal('fetch',f.fetch);});
afterEach(()=>{expect(f.fetch).not.toHaveBeenCalled();expect(f.writes).not.toHaveBeenCalled();vi.useRealTimers();vi.unstubAllGlobals()});
for(const source of sources){
 it.each(['normal','stale','missing','expired','future','wrong-date','wrong-property','failed-read'] as const)(`${source.domain} real getter is provider/write-free for %s despite force=true`,async state=>{
  const minutes=state==='stale'?6:state==='expired'?source.retentionMinutes+1:state==='future'?-1:2;
  const stamp=new Date(Date.now()-minutes*60_000).toISOString(),scope=`canonical:${property}:${source.domain}`;
  const sourceDate=state==='wrong-date'?'2026-11-13':date;
  f.document={scope,revision:7,state:{schemaVersion:1,domain:source.domain,propertyId:state==='wrong-property'?'different':property,source:'SYNTHETIC_SAVED',serviceDate:sourceDate,syncedAt:stamp,attempts:1,data:{date:sourceDate,today:{date:sourceDate},asOf:state==='wrong-date'?'2026-11-13T18:00:00Z':stamp,property:{id:property},propertyId:property,business:{propertyId:property},bookingMix:{period:{from:'2026-11-01',to:sourceDate}},marker:'synthetic authorized saved facts'}}};
  if(state==='missing')f.document=null;if(state==='failed-read')f.fail=true;
  if(state==='normal'||state==='stale'){
   const result=await source.read();expect(result.data).toMatchObject({marker:'synthetic authorized saved facts'});expect(result.sync).toMatchObject({syncedAt:stamp,freshness:state==='stale'?'STALE':'LIVE',revision:7});
  }else await expect(source.read()).rejects.toThrow();
  expect(f.reads).toHaveBeenCalledExactlyOnceWith(scope);
 });
}
