import {beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({doc:null as any,rows:[] as any[],samples:[] as {phase:string;start:number;end:number}[],delay:40,conflicts:0,conflictOnce:false,revokeOnRetry:false,receiptUnavailable:false,omitReturnedDocument:false}));
async function io(phase:string){const start=performance.now();await new Promise(r=>setTimeout(r,f.delay));f.samples.push({phase,start,end:performance.now()});}
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>{await io('authorization');return{permissions:f.revokeOnRetry&&f.conflicts?[]:'ALL',properties:['8335835769864192']}}}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async()=>{await io('session');return{id:'synthetic-actor',displayName:'Synthetic recorder'}},
 getSharedDocumentRaw:async()=>{await io('snapshot');return structuredClone(f.doc)},
 readWorldBarEventRows:async(_property:string,input:any)=>{await io('receipt');return f.receiptUnavailable?[]:structuredClone(f.rows.filter(r=>!input.id||r.id===input.id).slice(0,input.limit))},
 commitWorldBarDocument:async(property:string,state:unknown,expectedRevision:number,audit:any)=>{
  await io('atomic-persistence');if(f.conflictOnce){f.conflictOnce=false;f.doc.revision++;f.conflicts++;return{ok:false}}if(f.doc.revision!==expectedRevision){f.conflicts++;return{ok:false}}
  f.doc={scope:'world-at-bar:'+property,revision:expectedRevision+1,state:structuredClone(state)};
  f.rows.push({id:audit.id,occurred_at:audit.occurredAt,payload_json:structuredClone(audit.payload)});
  return{ok:true,documents:f.omitReturnedDocument?undefined:[structuredClone(f.doc)]};
 },
}));
import * as Domain from '@/domain/world-at-bar';
import {POST} from '@/app/api/bar/world-at-bar/route';
const gameId='00000000-0000-0000-0000-000000000001',property='8335835769864192';
beforeEach(()=>{vi.restoreAllMocks();f.rows=[];f.samples=[];f.delay=0;f.conflicts=0;f.conflictOnce=false;f.revokeOnRetry=false;f.receiptUnavailable=false;f.omitReturnedDocument=false;f.doc={scope:'world-at-bar:'+property,revision:1,state:{version:1,game:{id:gameId,startedAt:'2026-11-06T18:00:00Z',entries:[]},archivedGames:0,month:'2026-11',days:{}}};});
it.each([1,2,3])('measures authorization, atomic persistence and response construction (%s)',async sample=>{
 f.delay=40;
 let projectionMs=0,serializationMs=0;
 const project=Domain.projectWorldBar;vi.spyOn(Domain,'projectWorldBar').mockImplementation((...args)=>{const start=performance.now();try{return project(...args)}finally{projectionMs+=performance.now()-start}});
 const json=Response.json.bind(Response);vi.spyOn(Response,'json').mockImplementation((...args)=>{const start=performance.now();try{return json(...args)}finally{serializationMs+=performance.now()-start}});
 const body={requestId:crypto.randomUUID(),expectedActorId:'synthetic-actor',action:'ADD',gameId,country:'MX'};
 const start=performance.now(),response=await POST(new Request('https://synthetic.invalid/api/bar/world-at-bar',{method:'POST',body:JSON.stringify(body)})),totalMs=performance.now()-start;
 expect(response.status).toBe(200);const result=await response.json();expect(result.game.counts).toEqual({MX:1});expect(result.receipt.id).toBe(f.rows[0].id);
 const union=(names:string[])=>{const ranges=f.samples.filter(s=>names.includes(s.phase)).sort((a,b)=>a.start-b.start);let end=0,total=0;for(const r of ranges){total+=Math.max(0,r.end-Math.max(r.start,end));end=Math.max(end,r.end)}return total};
 const profile={sample,ioDelayMs:f.delay,totalMs,authorizationMs:union(['session','authorization']),storageMs:union(['snapshot','receipt','atomic-persistence']),projectionMs,serializationMs,calls:f.samples.map(s=>s.phase),bytes:JSON.stringify(result).length};
 console.info('DRINK_SAVE_PROFILE '+JSON.stringify(profile));
 if(process.env.DRINK_COUNTER_BASELINE!=='1'){
  expect(profile.calls.filter(n=>n==='session')).toHaveLength(1);expect(profile.calls.filter(n=>n==='authorization')).toHaveLength(1);
  expect(profile.calls.filter(n=>n==='snapshot')).toHaveLength(1);expect(profile.calls.filter(n=>n==='atomic-persistence')).toHaveLength(1);
 }
});

const add=()=>({requestId:crypto.randomUUID(),expectedActorId:'synthetic-actor',action:'ADD',gameId,country:'MX'});
const post=(body:unknown)=>POST(new Request('https://synthetic.invalid/api/bar/world-at-bar',{method:'POST',body:JSON.stringify(body)}));
it('rechecks canonical authority after a CAS conflict and denies newly revoked access',async()=>{
 f.conflictOnce=true;f.revokeOnRetry=true;expect((await post(add())).status).toBe(403);expect(f.rows).toHaveLength(0);expect(f.samples.filter(s=>s.phase==='authorization')).toHaveLength(2);
});
it('does not confirm a commit with unavailable receipt readback; the same request safely recovers',async()=>{
 const body=add();f.receiptUnavailable=true;expect((await post(body)).status).toBe(503);expect(f.rows).toHaveLength(1);
 f.receiptUnavailable=false;const response=await post(body),result=await response.json();expect(response.status).toBe(200);expect(result.replayed).toBe(true);expect(result.receipt.requestId).toBe(body.requestId);expect(result.game.counts).toEqual({MX:1});expect(f.rows).toHaveLength(1);
});
it('uses a canonical readback when the existing transaction response omits its document',async()=>{
 f.omitReturnedDocument=true;const response=await post(add());expect(response.status).toBe(200);expect((await response.json()).game.counts).toEqual({MX:1});expect(f.samples.filter(s=>s.phase==='snapshot')).toHaveLength(2);
});
