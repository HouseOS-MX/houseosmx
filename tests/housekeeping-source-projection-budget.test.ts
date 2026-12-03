import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {readCurrentHouseFields,readToolsFields} from '@/server/operational-read-projections';
import {getSharedDocument,getSharedDocumentsRaw} from '@/server/house-store';
import {writeFileSync} from 'node:fs';

const date='2026-12-02',stamp=date+'T22:55:00Z',scope='housekeeping-'+date;
const house={operatingDate:date,guestCases:Array.from({length:100},(_,i)=>({id:'synthetic-'+i,status:'OPEN',detail:'x'.repeat(10000)})),tasks:[],rooms:{},roomControls:{},auditTrail:Array.from({length:35},(_,i)=>({id:'retained-'+i,detail:'x'.repeat(400000)})),developmentTaskArchive:[]};
const tools={people:Array.from({length:65},(_,i)=>({id:'synthetic-'+i})),maintenanceTickets:[],standards:[],checklists:[],scheduleAssignments:[],eventPlans:[{id:'unrelated',detail:'x'.repeat(4000000)}]};
const work=Object.fromEntries(Array.from({length:30},(_,i)=>['bed-'+i,{status:'OPEN',evidence:[]}]));
const states:Record<string,unknown>={house,tools,[scope]:work,'requirement-lifecycle-v1':{controls:{}}};
let reads:Array<{path:string;bytes:number;fullHouse:boolean;fullTools:boolean}>,latency=0,bandwidth=Infinity;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(stamp));reads=[];
 vi.stubEnv('SUPABASE_URL','https://synthetic-inspection.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  const url=new URL(input);expect(url.origin).toBe('https://synthetic-inspection.invalid');expect(!init?.method||init.method==='GET').toBe(true);
  const row=(s:string)=>({scope:s,revision:9,state_json:states[s],updated_at:stamp,updated_by:'Synthetic original'});
  let payload:unknown,fullHouse=false,fullTools=false;
  if(url.pathname.endsWith('/houseos_get_operational_house')){payload={scope:'house',revision:9,state:house,updatedAt:stamp,updatedBy:'Synthetic original'};fullHouse=true;}
  else if(url.pathname.endsWith('/houseos_get_overview_document')){
   expect(url.searchParams.get('p_scope')).toBe('house');
   payload={scope:'house',revision:9,state:{operatingDate:date,guestCases:house.guestCases,tasks:[],rooms:{},roomControls:{},exceptions:[],eventPreflight:{}},updatedAt:stamp,updatedBy:'Synthetic original'};
  }
  else{
   expect(url.pathname.endsWith('/houseos_shared_documents')).toBe(true);
   const filter=url.searchParams.get('scope')!,select=url.searchParams.get('select')!;
   const scopes=filter.startsWith('eq.')?[filter.slice(3)]:filter.slice(4,-1).split(',').map(s=>s.replaceAll('"',''));
   fullTools=select==='*'&&scopes.includes('tools');
   payload=scopes.map(s=>{
    const r=row(s);if(select==='*')return r;
    return {scope:s,revision:9,updated_at:stamp,updated_by:r.updated_by,...Object.fromEntries(select.split(',').filter(v=>v.startsWith('field')).map(v=>{const [key,path]=v.split(':');return[key,(states[s] as Record<string,unknown>)[path.slice('state_json->'.length)]??null]}))};
   });
  }
  const body=JSON.stringify(payload),bytes=Buffer.byteLength(body);reads.push({path:url.pathname,bytes,fullHouse,fullTools});
  if(latency||Number.isFinite(bandwidth))await new Promise(r=>setTimeout(r,latency+bytes/bandwidth*1000));
  return new Response(body,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();latency=0;bandwidth=Infinity;});

it.each(['missing-rpc','malformed-proof'])('never falls back to a full House read after %s',async failure=>{
 vi.mocked(fetch).mockResolvedValueOnce(failure==='missing-rpc'?Response.json({error:'Unavailable'},{status:404}):Response.json({scope:'house',revision:9,state:{operatingDate:date},updatedAt:stamp,updatedBy:'Synthetic'}));
 await expect(readCurrentHouseFields(['guestCases','roomControls'],{overviewProjection:true})).rejects.toBeDefined();
 expect(fetch).toHaveBeenCalledOnce();expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('rpc/houseos_get_overview_document?p_scope=house');
});

it('retains the original full current-day barrier for an earlier projected House date',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({scope:'house',revision:8,state:{operatingDate:'2026-12-01',guestCases:[],rooms:{},roomControls:{},tasks:[]},updatedAt:'2026-12-01T22:00:00Z',updatedBy:'Original'}));
 const result=await readCurrentHouseFields(['guestCases','tasks','rooms','roomControls'],{overviewProjection:true});
 expect(result?.revision).toBe(9);expect(result?.state).toEqual({operatingDate:date,guestCases:house.guestCases,tasks:[],rooms:{},roomControls:{}});
 expect(vi.mocked(fetch).mock.calls.map(([url])=>new URL(String(url)).pathname)).toEqual(['/rest/v1/rpc/houseos_get_overview_document','/rest/v1/rpc/houseos_get_operational_house']);
 expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
});

it('bounds physical-action source reads while preserving exact revisions, controls and full writable before-images',async()=>{
 const results=[];
 for(const slow of [false,true])for(const variant of ['before','after'] as const)for(let n=0;n<3;n++){
  latency=slow?100:20;bandwidth=slow?4_000_000:20_000_000;reads=[];
  const began=performance.now();
  const [h,t,documents]=variant==='before'?await (async()=>{
   const [h,documents]=await Promise.all([getSharedDocument('house'),getSharedDocumentsRaw(['tools',scope,'requirement-lifecycle-v1'])]);return[h,documents.get('tools'),documents] as const;
  })():await Promise.all([readCurrentHouseFields(['operatingDate','guestCases','tasks','rooms','roomControls'],{overviewProjection:true}),readToolsFields(['people','maintenanceTickets','standards','checklists','scheduleAssignments']),getSharedDocumentsRaw([scope,'requirement-lifecycle-v1'])]);
  const elapsedMs=performance.now()-began;
  expect(h?.revision).toBe(9);expect(t?.revision).toBe(9);expect(h?.updatedAt).toBe(stamp);
  expect((h?.state as typeof house).guestCases).toEqual(house.guestCases);expect((t?.state as typeof tools).people).toEqual(tools.people);expect(documents.get(scope)?.state).toEqual(work);expect(documents.get('requirement-lifecycle-v1')?.state).toEqual({controls:{}});
  if(variant==='after'){expect(h?.state).not.toHaveProperty('auditTrail');expect(t?.state).not.toHaveProperty('eventPlans');expect(reads).toHaveLength(3);expect(reads.some(r=>r.fullHouse||r.fullTools)).toBe(false);expect(reads.reduce((n,r)=>n+r.bytes,0)).toBeLessThan(1_100_000);}
  else{expect(reads).toHaveLength(2);expect(reads.reduce((n,r)=>n+r.bytes,0)).toBeGreaterThan(19_000_000);}
  results.push({variant,connection:slow?'controlled_100ms_4MBps':'controlled_20ms_20MBps',n:n+1,elapsedMs,reads:[...reads]});
 }
 writeFileSync('.isolated/inspection-source-projection-measurements.json',JSON.stringify({basis:'Actual managed store serialization; synthetic 30-bed/65-person/100-case/14MB-audit fixture; injected link delay, NOT Production or database CPU latency',results},null,2));
},30000);
