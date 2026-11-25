import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import type {Requirement} from '@/domain/requirement';
import {staffSourceFixture,staffDate,staffInstant,staffProperty} from './helpers/staff-overview-fixture';
const m=vi.hoisted(()=>({house:null as any,tools:null as any,docs:new Map<string,any>(),saved:null as any,rows:[] as Requirement[],extra:[] as Requirement[],realPopulation:false,decisions:[] as any[],sourceValid:true,sourceEstablished:true,mutateProof:null as null|((s:any)=>void),fields:vi.fn(),population:vi.fn(),versions:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:async(scope:string,fields:string[])=>{m.fields(scope,fields);return{scope,revision:1,state:scope==='house'?m.house:m.tools};},getSharedDocumentsRaw:async()=>m.docs,getSharedDocument:()=>{throw Error('Default House/readers must not run');}}));
vi.mock('@/server/canonical-data',()=>({readCanonicalData:async()=>m.saved}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:()=>{throw Error('Provider/default canonical path forbidden');}}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:()=>{throw Error('Default ledger reader forbidden');},reconcileCloudbedsRoomMoves:()=>{throw Error('No reconciliation allowed');}}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:async(input:any)=>{m.population(input);if(m.realPopulation){const actual=await vi.importActual<typeof import('@/server/current-requirement-demand')>('@/server/current-requirement-demand');return actual.getCurrentRequirementPopulation(input);}return{decisions:m.decisions,sourceEstablished:m.sourceEstablished,retainedRequirements:m.rows};}}));
vi.mock('@/server/commissioning-baseline',()=>({commissioningBaselineRetiredIds:async()=>new Set<string>()}));
vi.mock('@/server/requirement-engine',()=>({evaluateRequirementEscalation:()=>({level:'NONE'})}));
vi.mock('@/server/binding-store',()=>({listAllRequirements:async(input:any)=>input?.sourceRefs?m.extra:m.rows,readOwnerAttentionVersions:async(actor:string,property:string,ids:string[])=>{m.versions(actor,property,ids);const s={rows:ids.map(id=>({id,updatedAt:staffInstant.replace('.000Z','.000000Z'),rowHash:'a'.repeat(32),contextHash:'b'.repeat(32),qualification:id.endsWith('1')?'CURRENT_OR_UNPROVEN_WINDOW':'PROVEN_ENDED',archived:false})),sourceValid:m.sourceValid,operatingDate:staffDate,sourceAsOf:m.saved?.data.asOf??null};m.mutateProof?.(s);return s;}}));
import {loadOwnerAttentionReview} from '@/server/owner-attention-review';
import {createOwnerReadDiagnostic,withOwnerReadDiagnostic} from '@/server/owner-attention-read-diagnostic';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {cloudbedsRequirementSourceRef} from '@/domain/cloudbeds-work';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(n:number,source='CLOUDBEDS')=>({id:id(n),key:'synthetic-'+n,propertyId:staffProperty,source,sourceRef:`stayover:r${n}:unit-1:2026-10-01`,subjectType:'ROOM',subjectId:'unit-1',observation:'Synthetic observation',requiredOutcome:'Synthetic canonical work '+n,ownerFunction:'Cleaning',priority:'HIGH',status:'OPEN',evidenceIds:[],relatedRequirementIds:[],policy:{source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean',evidencePolicy:[],verificationPolicy:'SOURCE',independentVerification:false,deadlinePolicy:'NONE',escalationPolicy:[]},createdAt:staffInstant,updatedAt:staffInstant}) as Requirement;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(staffInstant));vi.clearAllMocks();vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Network forbidden');}));const f=staffSourceFixture();m.house={...f.house,operatingDate:staffDate,rooms:{SAFE:'READY'},roomControls:{},tasks:[],guestCases:[]};m.tools={standards:[],maintenanceTickets:[]};m.docs=new Map([['requirement-lifecycle-v1',{state:{controls:{}}}],['cloudbeds-room-move-ledger-v1',{state:{assignments:{},moves:[]}}],['frontdesk-late-checkout-'+staffDate,{state:{}}],['housekeeping-'+staffDate,{state:{}}]]);m.saved={data:f.today,sync:{syncedAt:staffInstant,serviceDate:staffDate,domain:'pms-today',source:'CLOUDBEDS_PMS',scope:'canonical:'+staffProperty+':pms-today',freshness:'LIVE',ageMs:0}};m.rows=[row(1),row(2)];m.decisions=[{requirement:m.rows[0],category:'CAPACITY_CONTROL',disposition:'CURRENT',reason:'Current capacity remains unresolved.',reasonCode:'CURRENT_SERVICE_DATE'},{requirement:m.rows[1],category:'STAYOVER',disposition:'HISTORICAL',reason:'Confirmed prior daily window.',reasonCode:'SERVICE_WINDOW_COMPLETE'}];m.sourceValid=true;m.sourceEstablished=true;m.mutateProof=null;});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
beforeEach(()=>{m.realPopulation=false;m.extra=[];});
it('lists current protected attention separately from ended versions using only explicitly supplied saved inputs',async()=>{const v=await loadOwnerAttentionReview('synthetic-owner');expect(v.items.map(x=>[x.reviewState,x.eligible])).toEqual([['CURRENT_PROTECTED',false],['ENDED_ELIGIBLE',true]]);expect(m.population).toHaveBeenCalledTimes(1);const p=m.population.mock.calls[0][0];for(const key of ['requirements','runtime','tools','controls','queue','today','workDocument'])expect(key in p).toBe(true);expect(m.fields.mock.calls[0][1]).toContain('roomControls');expect(fetch).not.toHaveBeenCalled();});
it('does not grant eligibility from a forged proof flag for current work',async()=>{m.mutateProof=s=>{s.rows[0].qualification='PROVEN_ENDED';};expect((await loadOwnerAttentionReview('synthetic-owner')).items[0]).toMatchObject({reviewState:'CURRENT_PROTECTED',eligible:false});});
it('preserves the separate30s last-confirmed qualification while ended proof uses its actual5min saved source',async()=>{vi.setSystemTime(new Date(Date.parse(staffInstant)+230972));m.saved.sync.ageMs=230972;m.sourceEstablished=false;const v=await loadOwnerAttentionReview('synthetic-owner');expect(v.sourceState).toBe('LAST_CONFIRMED');expect(v.sourceAsOf).toBe(staffInstant);expect(m.population.mock.calls[0][0].queue.sourceFreshness).toBe('STALE');expect(v.populationComplete).toBe(false);expect(v.items[1].eligible).toBe(true);expect(fetch).not.toHaveBeenCalled();});
it('does not accept source-invalid eligibility even if row qualification incorrectly says ended',async()=>{m.sourceValid=false;expect((await loadOwnerAttentionReview('synthetic-owner')).items[1].eligible).toBe(false);});
it.each(['version','source','missing-row','missing-controls'])('fails visibly for changed %s rather than adopting new versions or returning a healthy zero',async kind=>{if(kind==='missing-controls')m.docs.delete('requirement-lifecycle-v1');else m.mutateProof=s=>{if(kind==='version')s.rows[0].updatedAt='2026-10-27T19:00:00.000001Z';if(kind==='source')s.sourceAsOf='2026-10-27T19:00:01.000Z';if(kind==='missing-row')s.rows.pop();};await expect(loadOwnerAttentionReview('synthetic-owner')).rejects.toThrow(/unavailable|changed/);expect(fetch).not.toHaveBeenCalled();});
it('retains expired original clocks and never invents current physical/source coverage',async()=>{vi.setSystemTime(new Date(Date.parse(staffInstant)+901000));m.sourceValid=false;m.sourceEstablished=false;const v=await loadOwnerAttentionReview('synthetic-owner');expect(v.sourceState).toBe('UNAVAILABLE');expect(v.sourceAsOf).toBe(staffInstant);expect(v.items.every(x=>!x.eligible)).toBe(true);expect(m.population.mock.calls[0][0].queue).toBe(null);});
it('does not promote a wrong-source canonical envelope to current coverage or eligibility',async()=>{m.saved.sync.source='UNTRUSTED_SOURCE';const v=await loadOwnerAttentionReview('synthetic-owner');expect(v.sourceState).toBe('UNAVAILABLE');expect(v.populationComplete).toBe(false);expect(v.items.every(x=>!x.eligible)).toBe(true);expect(m.population.mock.calls[0][0].queue).toBe(null);});
it.each([
 [30000,'CURRENT',true,true],
 [30001,'LAST_CONFIRMED',true,false],
 [300000,'LAST_CONFIRMED',true,false],
 [300001,'LAST_CONFIRMED',false,false],
 [360001,'LAST_CONFIRMED',false,false],
 [900000,'LAST_CONFIRMED',false,false],
 [900001,'UNAVAILABLE',false,false],
] as const)('does not renew an original source aged %sms from a freshly confirmed wrapper',async(originalAge,state,eligible,complete)=>{
 const original=new Date(Date.parse(staffInstant)-originalAge).toISOString();m.saved.data.asOf=original;
 // Deliberately leave both classification/proof stubs positive: this loader
 // must independently preserve its original clock and source-age bounds.
 const v=await loadOwnerAttentionReview('synthetic-owner');
 expect(v.sourceAsOf).toBe(original);expect(v.sourceState).toBe(state);expect(v.populationComplete).toBe(complete);expect(v.items[1].eligible).toBe(eligible);
 const input=m.population.mock.calls[0][0];expect(input.queue?.sourceFreshness??null).toBe(state==='UNAVAILABLE'?null:state==='CURRENT'?'LIVE':'STALE');expect(fetch).not.toHaveBeenCalled();
});
it('does not retain a future or invalid original clock under a fresh confirmation',async()=>{
 for(const asOf of [new Date(Date.parse(staffInstant)+1).toISOString(),'invalid']){m.saved.data.asOf=asOf;const v=await loadOwnerAttentionReview('synthetic-owner');expect(v.sourceAsOf).toBe(asOf);expect(v.sourceState).toBe('UNAVAILABLE');expect(v.populationComplete).toBe(false);expect(v.items.every(x=>!x.eligible)).toBe(true);}
 expect(fetch).not.toHaveBeenCalled();
});

it('rebuilds the complete saved read once when the canonical source advances during its version proof',async()=>{
 vi.setSystemTime(new Date(Date.parse(staffInstant)+2000));let calls=0;
 const next=new Date(Date.parse(staffInstant)+1000).toISOString();
 m.mutateProof=s=>{if(++calls===1){s.sourceAsOf=next;m.saved={...m.saved,data:{...m.saved.data,asOf:next},sync:{...m.saved.sync,syncedAt:next}};}};
 const result=await loadOwnerAttentionReview('synthetic-owner');
 expect(result.sourceAsOf).toBe(next);expect(result.items).toHaveLength(2);expect(result.items[1].eligible).toBe(true);
 expect(m.population).toHaveBeenCalledTimes(2);expect(m.fields).toHaveBeenCalledTimes(4);expect(m.versions).toHaveBeenCalledTimes(2);expect(fetch).not.toHaveBeenCalled();
});

it('reclassifies fresh original row versions instead of mixing the first read with a newer proof',async()=>{
 vi.setSystemTime(new Date(Date.parse(staffInstant)+2000));let calls=0;const next=new Date(Date.parse(staffInstant)+1000).toISOString();
 m.mutateProof=s=>{if(++calls===1)m.rows=m.rows.map((r,i)=>i===0?{...r,updatedAt:next}:r);for(const proof of s.rows)proof.updatedAt=m.rows.find(r=>r.id===proof.id)!.updatedAt.replace('.000Z','.000000Z');};
 const result=await loadOwnerAttentionReview('synthetic-owner');expect(result.items[0].updatedAt).toBe(next.replace('.000Z','.000000Z'));
 expect(m.population).toHaveBeenCalledTimes(2);expect(m.versions).toHaveBeenCalledTimes(2);expect(fetch).not.toHaveBeenCalled();
});

it('stops after a second changed proof and never retries missing proof, malformed data or denied authority',async()=>{
 m.mutateProof=s=>{s.sourceAsOf='2026-10-27T19:00:01.000Z';};
 await expect(loadOwnerAttentionReview('synthetic-owner')).rejects.toThrow(/changed/);expect(m.versions).toHaveBeenCalledTimes(2);
 for(const kind of ['missing','malformed','denied']){m.versions.mockClear();m.mutateProof=s=>{if(kind==='missing')s.rows.pop();if(kind==='malformed')s.rows[0].contextHash='invalid';if(kind==='denied')throw Error('Owner access denied');};
  await expect(loadOwnerAttentionReview('synthetic-owner')).rejects.toThrow();expect(m.versions).toHaveBeenCalledTimes(1);
 }
 expect(fetch).not.toHaveBeenCalled();
});

it('discards the first partial proof map when a later batch changes and reclassifies every fresh row',async()=>{
 vi.setSystemTime(new Date(Date.parse(staffInstant)+2000));const next=new Date(Date.parse(staffInstant)+1000).toISOString();let calls=0;
 m.rows=Array.from({length:81},(_,i)=>row(i+3));
 const current=()=>m.rows.map(requirement=>({requirement,category:'CAPACITY_CONTROL',disposition:'CURRENT',reason:'Current work remains protected.',reasonCode:'CURRENT_SERVICE_DATE'}));m.decisions=current();
 m.mutateProof=s=>{if(++calls===2){s.sourceAsOf=next;m.saved={...m.saved,data:{...m.saved.data,asOf:next},sync:{...m.saved.sync,syncedAt:next}};m.rows=m.rows.map(r=>({...r,requiredOutcome:'Fresh '+r.id}));m.decisions=current();}};
 const result=await loadOwnerAttentionReview('synthetic-owner');expect(result.items).toHaveLength(81);expect(result.items.every(r=>r.title.startsWith('Fresh ')&&!r.eligible)).toBe(true);expect(result.sourceAsOf).toBe(next);
 expect(m.versions).toHaveBeenCalledTimes(4);expect(m.versions.mock.calls.map(c=>c[2].length)).toEqual([80,1,80,1]);expect(m.population).toHaveBeenCalledTimes(2);expect(m.fields).toHaveBeenCalledTimes(4);expect(fetch).not.toHaveBeenCalled();
});

it('recomputes the operating date and original clocks across the existing07:00CDMX rollover',async()=>{
 const previous=new Date(Date.parse(staffDate+'T00:00:00Z')-86400000).toISOString().slice(0,10),first=staffDate+'T12:59:58.000Z',next=staffDate+'T13:00:00.000Z';let calls=0;
 vi.setSystemTime(new Date(staffDate+'T12:59:59.000Z'));m.house={...m.house,operatingDate:previous};m.saved={...m.saved,data:{...m.saved.data,date:previous,asOf:first},sync:{...m.saved.sync,serviceDate:previous,syncedAt:first}};
 m.mutateProof=s=>{if(++calls===1){vi.setSystemTime(new Date(staffDate+'T13:00:01.000Z'));m.house={...m.house,operatingDate:staffDate};m.saved={...m.saved,data:{...m.saved.data,date:staffDate,asOf:next},sync:{...m.saved.sync,serviceDate:staffDate,syncedAt:next}};}s.sourceAsOf=calls===1?next:m.saved.data.asOf;};
 const result=await loadOwnerAttentionReview('synthetic-owner');expect(result.operatingDate).toBe(staffDate);expect(result.sourceAsOf).toBe(next);expect(m.population).toHaveBeenCalledTimes(2);expect(m.fields).toHaveBeenCalledTimes(4);expect(m.versions).toHaveBeenCalledTimes(2);expect(fetch).not.toHaveBeenCalled();
});

it.each(['missing-row','duplicate','foreign-id','invalid-version','invalid-context','invalid-qualification','missing-clock','invalid-clock','invalid-date','denied','storage'])('does not rebuild malformed/unavailable %s even when source metadata also differs',async kind=>{
 m.mutateProof=s=>{s.sourceAsOf='2026-10-27T19:00:01.000Z';if(kind==='missing-row')s.rows.pop();if(kind==='duplicate')s.rows[1]={...s.rows[0]};if(kind==='foreign-id')s.rows[0].id=id(99);if(kind==='invalid-version')s.rows[0].updatedAt='invalid';if(kind==='invalid-context')s.rows[1].contextHash='invalid';if(kind==='invalid-qualification')s.rows[1].qualification=null;if(kind==='missing-clock')s.sourceAsOf=null;if(kind==='invalid-clock')s.sourceAsOf='invalid';if(kind==='invalid-date')s.operatingDate='2026-02-30';if(kind==='denied')throw Error('Owner access denied');if(kind==='storage')throw Error('Saved storage unavailable');};
 await expect(loadOwnerAttentionReview('synthetic-owner')).rejects.toThrow();expect(m.versions).toHaveBeenCalledTimes(1);expect(m.population).toHaveBeenCalledTimes(1);expect(fetch).not.toHaveBeenCalled();
});

it('does not upgrade source-invalid eligibility during a coherent reattempt',async()=>{
 vi.setSystemTime(new Date(Date.parse(staffInstant)+2000));let calls=0;const next=new Date(Date.parse(staffInstant)+1000).toISOString();m.sourceValid=false;
 m.mutateProof=s=>{if(++calls===1){s.sourceAsOf=next;m.saved={...m.saved,data:{...m.saved.data,asOf:next},sync:{...m.saved.sync,syncedAt:next}};}};
 const result=await loadOwnerAttentionReview('synthetic-owner');expect(result.items.every(r=>!r.eligible)).toBe(true);expect(m.versions).toHaveBeenCalledTimes(2);expect(result.sourceAsOf).toBe(next);expect(fetch).not.toHaveBeenCalled();
});

it('observes version RPC, malformed proof and second coherent-change failures without changing reads or thrown objects',async()=>{
 for(const kind of ['rpc','shape','change'] as const){m.versions.mockClear();m.population.mockClear();const error=Object.freeze(Error('Private version RPC failure')),d=createOwnerReadDiagnostic();m.mutateProof=s=>{if(kind==='rpc')throw error;if(kind==='shape')s.rows.pop();if(kind==='change')s.sourceAsOf='2026-10-27T19:00:01.000Z';};
  const caught=await withOwnerReadDiagnostic(d,async()=>{try{await loadOwnerAttentionReview('synthetic-owner');}catch(e){return e;}});
  expect(caught).toBeInstanceOf(Error);if(kind==='rpc')expect(caught).toBe(error);
  expect(d).toEqual({phase:kind==='rpc'?'VERSIONS_RPC':kind==='shape'?'PROOF_ROWS':'READ_CHANGED_SECOND',attempt:kind==='change'?2:1});
  expect(m.versions).toHaveBeenCalledTimes(kind==='change'?2:1);expect(m.population).toHaveBeenCalledTimes(kind==='change'?2:1);
 }
 expect(fetch).not.toHaveBeenCalled();
});

it.each([
 ['envelope','PROOF_ENVELOPE'],['date','PROOF_DATE'],['clock-type','PROOF_SOURCE_CLOCK'],['missing-row','PROOF_ROWS'],['duplicate','PROOF_ROWS'],['null-row','PROOF_ROWS'],
 ['foreign-id','PROOF_ROW_ID'],['version','PROOF_ROW_VERSION'],['original','PROOF_ORIGINAL'],['context','PROOF_ROW_CONTEXT'],['qualification','PROOF_ROW_CONTEXT'],['archived','PROOF_ROW_CONTEXT'],['original-clock','PROOF_SOURCE_CLOCK'],['new-clock','PROOF_SOURCE_CLOCK'],
] as const)('observes the existing %s guard without retrying, suppressing or exposing its rejected proof',async(kind,phase)=>{
 const d=createOwnerReadDiagnostic();m.mutateProof=s=>{if(kind==='envelope')s.sourceValid=null;if(kind==='date')s.operatingDate='2026-02-30';if(kind==='clock-type')s.sourceAsOf=42;if(kind==='missing-row')s.rows.pop();if(kind==='duplicate')s.rows[1]={...s.rows[0]};if(kind==='null-row')s.rows[0]=null;if(kind==='foreign-id')s.rows[0].id=id(99);if(kind==='version')s.rows[0].rowHash='invalid';if(kind==='original')m.rows[0].updatedAt='invalid';if(kind==='context')s.rows[0].contextHash='invalid';if(kind==='qualification')s.rows[0].qualification=null;if(kind==='archived')s.rows[0].archived=null;if(kind==='original-clock'){m.saved.data.asOf=null;s.sourceAsOf=staffInstant;}if(kind==='new-clock')s.sourceAsOf='invalid';};
 const caught=await withOwnerReadDiagnostic(d,async()=>{try{await loadOwnerAttentionReview('synthetic-owner');}catch(e){return e;}});
 expect(caught).toBeInstanceOf(Error);expect(d).toEqual({phase,attempt:1});expect(m.population).toHaveBeenCalledOnce();expect(m.versions).toHaveBeenCalledOnce();expect(fetch).not.toHaveBeenCalled();
 if(kind==='null-row')expect(caught).toBeInstanceOf(TypeError);else expect((caught as Error).message).toBe(['envelope','date','clock-type','missing-row','duplicate'].includes(kind)?'Canonical version/source proof is unavailable or changed during review.':['original-clock','new-clock'].includes(kind)?'Canonical source proof is unavailable during review.':'Canonical versions are unavailable during review. Reload the saved list.');
});

function canonicalCurrentTurnover(){
 const queue=buildCloudbedsOperationsQueue(m.saved.data,{sourceConfirmation:{at:staffInstant,current:true},at:new Date(staffInstant)}),item=queue.turnover.find(x=>x.roomID==='cb-24-1')!;
 expect(item?.workReleased).not.toBe(false);expect(item?.houseRoomId).toBeTruthy();
 const terminal:Requirement={...row(3),sourceRef:cloudbedsRequirementSourceRef(item),subjectId:item.houseRoomId!,roomId:item.houseRoomId!,status:'VERIFIED',priority:'HIGH',policy:{...row(3).policy,standardId:'std-cloudbeds-turnover',standardVersion:1}};
 m.realPopulation=true;m.extra=[terminal];return terminal;
}
it('reviews real current physical demand against its retained canonical row outside the initial active-only read',async()=>{
 const terminal=canonicalCurrentTurnover(),before=JSON.stringify({terminal,rows:m.rows,house:m.house,docs:[...m.docs]});
 const result=await loadOwnerAttentionReview('synthetic-owner'),item=result.items.find(r=>r.id===terminal.id)!;
 expect(item).toMatchObject({id:terminal.id,status:'OPEN',reviewState:'CURRENT_PROTECTED',eligible:false,updatedAt:staffInstant.replace('.000Z','.000000Z'),rowHash:'a'.repeat(32)});
 expect(terminal.status).toBe('VERIFIED');expect(JSON.stringify({terminal,rows:m.rows,house:m.house,docs:[...m.docs]})).toBe(before);expect(m.population).toHaveBeenCalledOnce();expect(fetch).not.toHaveBeenCalled();
});
it('still rejects a changed retained canonical row rather than adopting the later proof version',async()=>{
 const terminal=canonicalCurrentTurnover();m.mutateProof=s=>{const p=s.rows.find((r:any)=>r.id===terminal.id);if(p)p.updatedAt='2026-10-27T19:00:01.000000Z';};
 await expect(loadOwnerAttentionReview('synthetic-owner')).rejects.toThrow(/changed/);expect(m.population).toHaveBeenCalledTimes(2);expect(terminal.status).toBe('VERIFIED');expect(fetch).not.toHaveBeenCalled();
});
it('does not invent a canonical original from a projected decision or a valid-looking SQL proof',async()=>{
 m.decisions.push({requirement:row(3),category:'TURNOVER',disposition:'CURRENT',reason:'Synthetic current work',reasonCode:'SOURCE_CURRENT_TURNOVER'});const d=createOwnerReadDiagnostic();
 await expect(withOwnerReadDiagnostic(d,()=>loadOwnerAttentionReview('synthetic-owner'))).rejects.toThrow('Canonical versions are unavailable');expect(d).toEqual({phase:'PROOF_ORIGINAL',attempt:1});expect(m.population).toHaveBeenCalledOnce();expect(fetch).not.toHaveBeenCalled();
});
