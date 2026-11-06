import {expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {prepareWorldBar,projectWorldBar,type WorldBarState,WorldBarError} from '@/domain/world-at-bar';
const Shared=await import(new URL('../public/world-at-the-bar-shared.mjs',import.meta.url).href);
const memory=()=>{const rows=new Map<string,string>();return{getItem:(k:string)=>rows.get(k)??null,setItem:(k:string,v:string)=>rows.set(k,v),removeItem:(k:string)=>rows.delete(k)};};
const deferred=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return{promise,resolve}};
const response=(body:any,status=200)=>({ok:status===200,status,json:async()=>structuredClone(body)});
function service(){
 let state:WorldBarState|null=null,revision=0,active=0,maxActive=0;
 const receipts=new Map<string,{hash:string;receipt:any}>(),posts:any[]=[],at='2026-11-06T20:00:00.000Z';
 const snapshot=(id:string)=>({ok:true,...projectWorldBar(state,revision,{id,name:id},at)});
 function commit(command:any,actor:string){
  if(command.expectedActorId!==actor)throw new WorldBarError('The signed-in account changed.',409);
  const key=actor+':'+command.requestId,hash=JSON.stringify(command),previous=receipts.get(key);
  if(previous){if(previous.hash!==hash)throw new WorldBarError('Different command.',409);return{...snapshot(actor),receipt:previous.receipt,replayed:true}}
  const id=randomUUID(),next=prepareWorldBar(state,command,{id:actor,name:actor},at,id,hash,revision+1);state=next.state;revision++;
  const receipt={id,requestId:command.requestId,action:command.action,gameId:next.event.gameId,at};receipts.set(key,{hash,receipt});return{...snapshot(actor),receipt};
 }
 const connect=(actor:()=>string,hook?:(command:any,result:any)=>Promise<void>)=>async(_url:string,init?:any)=>{
  if(!init?.method)return response(snapshot(actor()));const command=JSON.parse(init.body);posts.push(command);active++;maxActive=Math.max(maxActive,active);
  try{const result=commit(command,actor());await hook?.(command,result);return response(result)}catch(e){if(e instanceof WorldBarError)return response({ok:false,error:e.message},e.status);throw e}finally{active--}
 };
 return{connect,commit,snapshot,posts,receipts,get maxActive(){return maxActive},get revision(){return revision}};
}

it('accepts rapid same/mixed-country taps immediately, then confirms each individual receipt in order',async()=>{
 const server=service(),hold=deferred(),store=memory();let blocked=true;
 const client=Shared.createSharedGame({intents:store,request:server.connect(()=> 'A',async c=>{if(c.action==='ADD'&&blocked){blocked=false;await hold.promise}})});await client.open();
 const countries=['MX','MX','GB','JP','MX','US'],start=performance.now(),saved=countries.map(country=>client.command('ADD',{country})),admissionMs=performance.now()-start;
 expect(admissionMs).toBeLessThan(100);expect(client.view()).toMatchObject({status:'saving',canAdd:true});expect(client.view().queue.map((c:any)=>c.country)).toEqual(countries);
 expect(Shared.stats(client.view().snapshot).total).toBe(0);expect(JSON.parse(store.getItem(Shared.PENDING_KEY)!).queue).toHaveLength(6);
 expect(server.posts.filter(c=>c.action==='ADD')).toHaveLength(1);expect(await client.command('UNDO',{entryId:'anything'})).toBe(false);expect(await client.command('NEW_GAME')).toBe(false);
 hold.resolve();expect(await Promise.all(saved)).toEqual(countries.map(()=>true));expect(client.view().snapshot.game.counts).toEqual({MX:3,GB:1,JP:1,US:1});
 expect(new Set(server.posts.map(c=>c.requestId)).size).toBe(server.posts.length);expect(server.maxActive).toBe(1);expect(store.getItem(Shared.PENDING_KEY)).toBeNull();
 console.info('DRINK_TAP_PROFILE '+JSON.stringify({taps:countries.length,admissionMs,confirmedOnly:true}));
});

it('bounds the queue and refuses extra taps without silently dropping accepted entries',async()=>{
 const server=service(),hold=deferred();const client=Shared.createSharedGame({intents:memory(),request:server.connect(()=> 'A',async c=>{if(c.action==='ADD')await hold.promise})});await client.open();
 const accepted=Array.from({length:Shared.MAX_PENDING},()=>client.command('ADD',{country:'MX'}));expect(client.view().queue).toHaveLength(Shared.MAX_PENDING);expect(client.view().canAdd).toBe(false);
 expect(await client.command('ADD',{country:'GB'})).toBe(false);hold.resolve();await Promise.all(accepted);expect(client.view().snapshot.game.counts).toEqual({MX:Shared.MAX_PENDING});
});

it('stops on an ambiguous commit and retries the same IDs without losing or duplicating the queued tail',async()=>{
 const server=service();let fail=true;const client=Shared.createSharedGame({intents:memory(),request:server.connect(()=> 'A',async c=>{if(c.action==='ADD'&&fail){fail=false;throw Error('Connection lost after commit')}})});await client.open();
 const a=client.command('ADD',{country:'MX'}),b=client.command('ADD',{country:'GB'}),ids=client.view().queue.map((c:any)=>c.requestId);expect(await Promise.all([a,b])).toEqual([false,false]);
 expect(client.view()).toMatchObject({status:'not-saved',canAdd:false});expect(client.view().queue).toHaveLength(2);expect(Shared.stats(client.view().snapshot).total).toBe(0);
 expect(await client.retry()).toBe(true);expect(client.view().snapshot.game.counts).toEqual({MX:1,GB:1});expect(server.posts.filter(c=>c.action==='ADD').map(c=>c.requestId)).toEqual([ids[0],...ids]);
});

it('recovers every pending tap after refresh, requires explicit retry, and checks a committed first receipt safely',async()=>{
 const server=service(),store=memory();let fail=true;const request=server.connect(()=> 'A',async c=>{if(c.action==='ADD'&&fail){fail=false;throw Error('Response lost')}});
 const first=Shared.createSharedGame({intents:store,request});await first.open();await Promise.all([first.command('ADD',{country:'MX'}),first.command('ADD',{country:'MX'}),first.command('ADD',{country:'FR'})]);
 const ids=first.view().queue.map((c:any)=>c.requestId),before=server.posts.length,reopened=Shared.createSharedGame({intents:store,request});await reopened.open();
 expect(server.posts).toHaveLength(before);expect(reopened.view().queue.map((c:any)=>c.requestId)).toEqual(ids);expect(reopened.view().status).toBe('not-saved');
 expect(await reopened.retry()).toBe(true);expect(reopened.view().snapshot.game.counts).toEqual({MX:2,FR:1});expect(store.getItem(Shared.PENDING_KEY)).toBeNull();
});

it('retains an earlier account queue without submitting it under a different account',async()=>{
 const server=service(),store=memory();let actor='A',fail=true;const request=server.connect(()=>actor,async c=>{if(c.action==='ADD'&&fail){fail=false;throw Error('Response lost')}});
 const first=Shared.createSharedGame({intents:store,request});await first.open();await first.command('ADD',{country:'MX'});const id=first.view().pending.requestId;
 actor='B';const reopened=Shared.createSharedGame({intents:store,request});await reopened.open();const count=server.posts.length;expect(await reopened.retry()).toBe(false);expect(server.posts).toHaveLength(count);
 expect(reopened.view()).toMatchObject({canAdd:false,pending:{expectedActorId:'A',requestId:id}});actor='A';await reopened.refresh();expect(await reopened.retry()).toBe(true);expect(server.snapshot('A').game?.counts).toEqual({MX:1});
});

it('never retargets queued drinks when another device starts a new game',async()=>{
 const server=service(),hold=deferred();let first=true;const client=Shared.createSharedGame({intents:memory(),request:server.connect(()=> 'A',async c=>{if(c.action==='ADD'&&first){first=false;await hold.promise}})});await client.open();
 const old=client.view().snapshot.game.id,a=client.command('ADD',{country:'MX'}),b=client.command('ADD',{country:'GB'});
 server.commit({requestId:randomUUID(),action:'NEW_GAME',gameId:old,expectedActorId:'B'},'B');hold.resolve();expect(await a).toBe(true);expect(await b).toBe(false);
 expect(client.view().pending).toMatchObject({country:'GB',gameId:old});expect(await client.retry()).toBe(false);expect(server.snapshot('A').game?.counts).toEqual({});
 expect(server.posts.filter(c=>c.action==='ADD').every(c=>c.gameId===old)).toBe(true);
});

it('two devices preserve both streams and converge on refresh without added polling',async()=>{
 const server=service(),a=Shared.createSharedGame({intents:memory(),request:server.connect(()=> 'A')}),b=Shared.createSharedGame({intents:memory(),request:server.connect(()=> 'B')});await a.open();await b.open();
 expect(await Promise.all([a.command('ADD',{country:'MX'}),b.command('ADD',{country:'GB'}),a.command('ADD',{country:'MX'}),b.command('ADD',{country:'JP'})])).toEqual([true,true,true,true]);
 await a.refresh();await b.refresh();expect(a.view().snapshot.game.counts).toEqual({MX:2,GB:1,JP:1});expect(b.view().snapshot.game.counts).toEqual(a.view().snapshot.game.counts);
 const undo=a.view().snapshot.undoEntryId;expect(await a.command('UNDO',{entryId:undo})).toBe(true);await b.refresh();expect(b.view().snapshot.game.counts).toEqual({MX:1,GB:1,JP:1});
});

it.each([401,403,409,503,520,521])('retains individual intents and pauses the tail after HTTP %s',async status=>{
 const server=service();let reject=true;const base=server.connect(()=> 'A'),request=async(u:string,init:any)=>init?.method&&JSON.parse(init.body).action==='ADD'&&reject?response({ok:false,error:'Synthetic denial'},status):base(u,init);
 const client=Shared.createSharedGame({intents:memory(),request});await client.open();await Promise.all([client.command('ADD',{country:'MX'}),client.command('ADD',{country:'GB'})]);const ids=client.view().queue.map((c:any)=>c.requestId);
 expect(client.view()).toMatchObject({status:'not-saved',canAdd:false});expect(client.view().queue).toHaveLength(2);reject=false;expect(await client.retry()).toBe(true);expect(server.posts.filter(c=>c.action==='ADD').map(c=>c.requestId)).toEqual(ids);
});

it('never accepts an unrelated response receipt as confirmation',async()=>{
 const server=service(),client=Shared.createSharedGame({intents:memory(),request:server.connect(()=> 'A',async(c,result)=>{if(c.action==='ADD')result.receipt.requestId=randomUUID()})});await client.open();
 expect(await client.command('ADD',{country:'MX'})).toBe(false);expect(Shared.stats(client.view().snapshot).total).toBe(0);expect(client.view().queue).toHaveLength(1);
});

it('fails closed before recording when pending-entry storage is unavailable',async()=>{
 const server=service(),store=memory();store.setItem=()=>{throw Error('Synthetic quota unavailable')};const client=Shared.createSharedGame({intents:store,request:server.connect(()=> 'A')});
 expect(await client.open()).toBe(false);expect(server.posts).toEqual([]);expect(client.view()).toMatchObject({status:'unavailable',canAdd:false});
});

it('retains malformed saved queue bytes rather than overwriting or replaying them',async()=>{
 const server=service(),store=memory(),raw='{"version":2,"queue":"unreadable"}';store.setItem(Shared.PENDING_KEY,raw);const client=Shared.createSharedGame({intents:store,request:server.connect(()=> 'A')});
 await client.open();expect(server.posts).toEqual([]);expect(store.getItem(Shared.PENDING_KEY)).toBe(raw);expect(client.view().canAdd).toBe(false);
});

it('keeps the original request recoverable if local checkpointing fails after the server receipt',async()=>{
 const server=service(),store=memory(),client=Shared.createSharedGame({intents:store,request:server.connect(()=> 'A')});await client.open();
 const remove=store.removeItem;store.removeItem=()=>{throw Error('Synthetic session storage unavailable')};expect(await client.command('ADD',{country:'MX'})).toBe(false);
 const id=client.view().pending.requestId;expect(client.view().status).toBe('not-saved');expect(store.getItem(Shared.PENDING_KEY)).not.toBeNull();
 store.removeItem=remove;expect(await client.retry()).toBe(true);expect(server.posts.filter(c=>c.action==='ADD').map(c=>c.requestId)).toEqual([id,id]);expect(server.snapshot('A').game?.counts).toEqual({MX:1});
});
