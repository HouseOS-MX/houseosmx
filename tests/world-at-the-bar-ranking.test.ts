import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
const Layout=await import(new URL('../public/world-at-the-bar-layout.mjs',import.meta.url).href);
const Shared=await import(new URL('../public/world-at-the-bar-shared.mjs',import.meta.url).href);
const choices=['MX','GB','JP','FR'];
const ranked=(counts:Record<string,number>,desired=choices)=>Layout.rankedCountryOrder(desired,Object.entries(counts).map(([code,count])=>({code,count})));
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-06T18:00:00Z'))});
afterEach(()=>vi.useRealTimers());
function board(){let latest:string[]=[],waiting=false,shown:string[]=[],renders=0;const order=Layout.createAutomaticCountryOrder({now:Date.now,onReady:()=>{shown=order.update(latest,waiting);renders++}});return{order,render(counts:Record<string,number>,pending=false,desired=choices){latest=ranked(counts,desired);waiting=pending;shown=order.update(latest,pending);return shown},get shown(){return shown},get renders(){return renders}}}

describe('automatic confirmed-country ranking',()=>{
 it('keeps the save notice between the paging buttons instead of resizing the country board',()=>{
  const html=readFileSync('src/server/assets/world-at-the-bar.html','utf8');
  const pager=html.slice(html.indexOf('id="previousCountries"'),html.indexOf('id="nextCountries"'));
  expect(pager).toContain('class="save-strip"');
  expect(pager).toContain('id="message"');
  expect(pager).toContain('id="countryPage"');
 });
 it('keeps a second tap two seconds later on the same country, then reorders after three idle seconds',()=>{
  const html=readFileSync('src/server/assets/world-at-the-bar.html','utf8');
  const quietMs=Number(html.match(/createAutomaticCountryOrder\(\{[^}]*quietMs:\s*(\d+)/)?.[1]);
  expect(quietMs).toBe(3000);
  let latest=['MX','JP'],shown:string[]=[];
  const order=Layout.createAutomaticCountryOrder({quietMs,now:Date.now,onReady:()=>{shown=order.update(latest)}});
  shown=order.update(latest);
  const taps:string[]=[];
  for(const gap of [2000,2999]){
   taps.push(shown[1]);
   order.interact();
   latest=['JP','MX'];
   shown=order.update(latest);
   vi.advanceTimersByTime(gap);
   expect(shown).toEqual(['MX','JP']);
  }
  expect(taps).toEqual(['JP','JP']);
  vi.advanceTimersByTime(1);
  expect(shown).toEqual(latest);
 });
 it('opens highest first, has deterministic alphabetical ties and puts every zero last',()=>{expect(ranked({MX:2,GB:2,JP:4})).toEqual(['JP','MX','GB','FR']);expect(ranked({GB:2,JP:4,MX:2},[...choices].reverse())).toEqual(['JP','MX','GB','FR']);expect(ranked({})).toEqual(['FR','JP','MX','GB']);expect(ranked({FR:0,JP:1,MX:0,GB:0})).toEqual(['JP','FR','MX','GB'])});
 it('automatically applies confirmed save, Undo and fresh readback rankings',()=>{const b=board();expect(b.render({MX:2,JP:1})).toEqual(['MX','JP','FR','GB']);expect(b.render({MX:2,JP:3})).toEqual(['JP','MX','FR','GB']);expect(b.render({MX:2,JP:2})).toEqual(['JP','MX','FR','GB']);expect(b.render({MX:2,JP:1})).toEqual(['MX','JP','FR','GB']);expect(b.render({GB:8,MX:2,JP:1})).toEqual(['GB','MX','JP','FR'])});
 it('does not move or remove a pointer target until release and the quiet gap',()=>{const b=board();const initial=b.render({MX:3,JP:2});b.order.hold('pointer:1');expect(b.render({GB:9},false,['GB','FR'])).toEqual(initial);vi.advanceTimersByTime(2000);expect(b.shown).toEqual(initial);b.order.release('pointer:1');vi.advanceTimersByTime(1499);expect(b.shown).toEqual(initial);vi.advanceTimersByTime(1);expect(b.shown).toEqual(['GB','FR']);expect(b.renders).toBe(1)});
 it('retains positions across overlapping pointer/keyboard input and applies only the latest ranking',()=>{const b=board(),initial=b.render({MX:4,JP:1});b.order.hold('pointer:1');b.order.hold('key:Space');b.render({JP:6});b.order.release('pointer:1');vi.advanceTimersByTime(1000);expect(b.shown).toEqual(initial);b.render({GB:9,JP:6});b.order.release('key:Space');vi.advanceTimersByTime(1500);expect(b.shown).toEqual(['GB','JP','FR','MX']);expect(b.renders).toBe(1)});
 it('defers a whole queued burst, including paused failures, then settles without another tap',()=>{const b=board(),initial=b.render({MX:3,JP:2});b.order.interact();expect(b.render({JP:4,MX:3},true)).toEqual(initial);vi.advanceTimersByTime(5000);expect(b.shown).toEqual(initial);expect(b.render({JP:8,GB:4},true)).toEqual(initial);expect(b.render({JP:8,GB:4},false)).toEqual(['JP','GB','FR','MX'])});
 it('extends the quiet gap for rapid taps and recovers cancelled/background interactions',()=>{const b=board(),initial=b.render({MX:3});b.order.interact();b.render({JP:4});vi.advanceTimersByTime(1000);b.order.interact();vi.advanceTimersByTime(1499);expect(b.shown).toEqual(initial);vi.advanceTimersByTime(1);expect(b.shown[0]).toBe('JP');b.order.hold('pointer:stale');b.render({GB:10});b.order.releaseAll();vi.advanceTimersByTime(1500);expect(b.shown[0]).toBe('GB')});
 it('deduplicates choices without mutating confirmed counts or hiding a saved country',()=>{const counts={MX:4,JP:1},before=JSON.stringify(counts),desired=['MX','GB','MX','JP'];expect(ranked(counts,desired)).toEqual(['MX','JP','GB']);expect(JSON.stringify(counts)).toBe(before);expect(desired).toEqual(['MX','GB','MX','JP'])});
 it('does not install a polling loop or request when idle',()=>{const b=board();b.render({MX:1});b.order.interact();vi.advanceTimersByTime(60000);expect(b.renders).toBe(0);expect(vi.getTimerCount()).toBe(0)});
 it('keeps targets fixed between one-second taps, then automatically settles after the burst',()=>{const b=board(),initial=b.render({MX:3,JP:2});for(let count=3;count<=6;count++){b.order.hold('pointer:1');b.order.interact();b.render({MX:3,JP:count});b.order.release('pointer:1');vi.advanceTimersByTime(1000);expect(b.shown).toEqual(initial)}vi.advanceTimersByTime(500);expect(b.shown).toEqual(['JP','MX','FR','GB'])});
});

it('keeps each rapid tap country and retry ID bound while individual receipts change ranks',async()=>{
 const b=board(),store=new Map<string,string>(),commands:any[]=[],releases:Array<()=>void>=[];let revision=1,counts:Record<string,number>={MX:2,JP:1};
 const snapshot=()=>({ok:true,revision,viewer:{id:'synthetic-A'},game:{id:'same-game',counts:{...counts}},summary:{}});
 const client=Shared.createSharedGame({intents:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)},onChange:(v:any)=>b.render(v.snapshot?.game.counts||{},v.busy||Boolean(v.pending)),request:async(_:string,init:any)=>{
  if(!init?.method)return{ok:true,json:async()=>snapshot()};const c=JSON.parse(init.body);commands.push(c);
  const response=()=>({ok:true,json:async()=>({...snapshot(),receipt:{id:c.requestId,requestId:c.requestId,action:c.action,gameId:c.gameId}})});
  if(c.action==='OPEN')return response();return new Promise(resolve=>releases.push(()=>{counts[c.country]=(counts[c.country]||0)+1;revision++;resolve(response())}));
 }});
 await client.open();const initial=[...b.shown];b.order.hold('pointer:1');b.order.interact();const p1=client.command('ADD',{country:'JP'}),p2=client.command('ADD',{country:'JP'}),p3=client.command('ADD',{country:'GB'});b.order.release('pointer:1');
 expect(client.view().queue.map((c:any)=>c.country)).toEqual(['JP','JP','GB']);releases.shift()!();await p1;expect(b.shown).toEqual(initial);releases.shift()!();await p2;expect(b.shown).toEqual(initial);releases.shift()!();await p3;await Promise.resolve();expect(b.shown).toEqual(initial);vi.advanceTimersByTime(1500);
 expect(b.shown).toEqual(['JP','MX','GB','FR']);expect(commands.filter(c=>c.action==='ADD').map(c=>c.country)).toEqual(['JP','JP','GB']);expect(new Set(commands.map(c=>c.requestId)).size).toBe(commands.length);expect(client.view().snapshot.game.counts).toEqual({MX:2,JP:3,GB:1});
 // Another authorized device's canonical GET changes the order without a timer read.
 counts={...counts,GB:8};revision++;await client.refresh();expect(b.shown[0]).toBe('GB');expect(commands.filter(c=>c.action==='ADD')).toHaveLength(3);
});
