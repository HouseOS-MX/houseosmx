import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
const f=vi.hoisted(()=>({actor:'synthetic-a',docs:new Map<string,any>(),events:[] as any[]}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>f.actor?{value:f.actor}:undefined})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async(user:any)=>({permissions:user.id==='denied'?[]:['BAR_GAME_VIEW'],properties:user.id==='other-property'?['other']:['8335835769864192']})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async(token:string)=>token?{id:token,displayName:token,role:'Volunteer',active:true}:null,
 getSharedDocumentRaw:async(scope:string)=>structuredClone(f.docs.get(scope)||null),
 readWorldBarEventRows:async(_property:string,q:any)=>structuredClone(f.events.filter(e=>!q.id||e.id===q.id).slice(0,q.limit)),
 commitWorldBarDocument:async(property:string,state:any,revision:number,event:any)=>{const scope=`world-at-bar:${property}`;if((f.docs.get(scope)?.revision||0)!==revision)return{ok:false};const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);f.events.push({id:event.id,occurred_at:event.occurredAt,payload_json:structuredClone(event.payload)});return{ok:true,documents:[structuredClone(document)]}},
}));
import {GET,POST} from '@/app/api/bar/world-at-bar/route';
const url='https://synthetic.invalid/api/bar/world-at-bar';
const read=async()=>{const r=await GET(new Request(url));expect(r.status).toBe(200);return r.json()};
async function post(action:string,view:any,extra:Record<string,unknown>={}){const body={requestId:randomUUID(),action,expectedActorId:f.actor,gameId:view?.game?.id??null,...extra};const response=await POST(new Request(url,{method:'POST',headers:{'content-type':'application/json',origin:'https://synthetic.invalid'},body:JSON.stringify(body)}));return{response,body,saved:await response.json()};}
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-18T05:58:00Z'));f.actor='synthetic-a';f.docs.clear();f.events=[]});
afterEach(()=>vi.useRealTimers());
it('saves and rereads the same Tuesday night before/after midnight for two authorized users, including an expired extension',async()=>{
 const opened=await post('OPEN',null);expect(opened.response.status).toBe(200);const first=opened.saved;
 expect(first.closing).toEqual({date:'2026-11-17',deadline:'2026-11-18T06:00:00.000Z'});
 const extension=await post('EXTEND_CLOSING',first,{closingDate:first.closing.date,expectedClosingAt:first.closing.deadline});expect(extension.response.status).toBe(200);
 vi.setSystemTime(new Date('2026-11-18T06:01:00Z'));f.actor='synthetic-b';const reopened=await read();expect(reopened.closing).toEqual({date:'2026-11-17',deadline:'2026-11-18T06:05:00.000Z'});expect(reopened.game).toEqual(first.game);
 const second=await post('EXTEND_CLOSING',reopened,{closingDate:reopened.closing.date,expectedClosingAt:reopened.closing.deadline});expect(second.response.status).toBe(200);expect(second.saved.closing.deadline).toBe('2026-11-18T06:10:00.000Z');
 vi.setSystemTime(new Date('2026-11-18T06:11:00Z'));f.actor='synthetic-a';const expired=await read();expect(expired.closing).toEqual(second.saved.closing);
 const third=await post('EXTEND_CLOSING',expired,{closingDate:expired.closing.date,expectedClosingAt:expired.closing.deadline});expect(third.response.status).toBe(200);expect(third.saved.closing).toEqual({date:'2026-11-17',deadline:'2026-11-18T06:16:00.000Z'});
 const replay=await POST(new Request(url,{method:'POST',body:JSON.stringify(extension.body)}));expect(replay.status).toBe(200);expect((await replay.json()).replayed).toBe(true);expect(f.events.filter(e=>e.payload_json.action==='EXTEND_CLOSING')).toHaveLength(3);
 f.actor='synthetic-b';expect((await read()).closing).toEqual(third.saved.closing);expect(f.docs.size).toBe(1);
});
it('retains stale-intent conflict, property and authorization protections with the new defaults',async()=>{
 const first=(await post('OPEN',null)).saved;
 const extra={closingDate:first.closing.date,expectedClosingAt:first.closing.deadline};expect((await post('EXTEND_CLOSING',first,extra)).response.status).toBe(200);
 const before=structuredClone([...f.docs]);expect((await post('EXTEND_CLOSING',first,extra)).response.status).toBe(409);expect([...f.docs]).toEqual(before);
 for(const actor of ['denied','other-property','']){f.actor=actor;expect((await GET(new Request(url))).status).toBe(actor?403:401);expect((await post('EXTEND_CLOSING',first,extra)).response.status).toBe(actor?403:401);expect([...f.docs]).toEqual(before)}
});
