import {describe,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {decodeWorldBarState,prepareWorldBar,projectWorldBar,worldBarClosing,worldBarWindow,type WorldBarState} from '@/domain/world-at-bar';
const {closingCountdown}=await import(new URL('../public/world-at-the-bar-shared.mjs',import.meta.url).href);
const actor={id:'synthetic-recorder',name:'Synthetic recorder'};
const cases=[
 ['Monday','2026-11-16','2026-11-17T05:00:00.000Z'],
 ['Tuesday','2026-11-17','2026-11-18T06:00:00.000Z'],
 ['Wednesday','2026-11-18','2026-11-19T05:00:00.000Z'],
 ['Thursday','2026-11-19','2026-11-20T06:00:00.000Z'],
 ['Friday','2026-11-20','2026-11-21T06:00:00.000Z'],
 ['Saturday','2026-11-21','2026-11-22T06:00:00.000Z'],
 ['Sunday','2026-11-22','2026-11-23T05:00:00.000Z'],
] as const;
const iso=(n:number)=>new Date(n).toISOString();
const open=(at:string)=>prepareWorldBar(null,{requestId:randomUUID(),action:'OPEN',expectedActorId:actor.id,gameId:null},actor,at,randomUUID(),'synthetic-hash',1).state;
function extend(state:WorldBarState,at:string){const closing=worldBarClosing(state,at);return prepareWorldBar(state,{requestId:randomUUID(),action:'EXTEND_CLOSING',expectedActorId:actor.id,gameId:state.game.id,closingDate:closing.date,expectedClosingAt:closing.deadline},actor,at,randomUUID(),'synthetic-hash',2);}
describe('Jorge weekday closing defaults and stable bar-night identity',()=>{
 it.each(cases)('%s uses its confirmed end-of-night CDMX deadline',(_day,date,deadline)=>{
  const at=date+'T20:00:00.000Z',state=open(at),before=structuredClone(state);
  expect(worldBarClosing(null,at)).toEqual({date,deadline});expect(worldBarClosing(state,at)).toEqual({date,deadline});expect(state).toEqual(before);expect(state.closing).toBeUndefined();
 });
 it('all weekday defaults are independent of the host timezone',()=>{
  const previous=process.env.TZ;
  try{for(const zone of ['UTC','Pacific/Auckland','America/Los_Angeles']){process.env.TZ=zone;for(const [_day,date,deadline] of cases)expect(worldBarClosing(null,date+'T20:00:00Z')).toEqual({date,deadline})}}
  finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous}
 });
 it.each(cases)('%s keeps +5 available both before and after its deadline',(_day,date,deadline)=>{
  const end=Date.parse(deadline),state=open(iso(end-120000)),first=extend(state,iso(end-120000));
  expect(first.state.closing).toEqual({date,deadline:iso(end+300000)});expect(first.event).toMatchObject({closingDate:date,previousClosingAt:deadline,closingAt:iso(end+300000)});
  const next=extend(first.state,iso(end+60000));expect(next.state.closing).toEqual({date,deadline:iso(end+600000)});
  const expired=extend(next.state,iso(end+660000));expect(expired.state.closing).toEqual({date,deadline:iso(end+960000)});
  expect(expired.state.game).toEqual(state.game);expect(expired.state.days).toEqual(state.days);expect(expired.state.archivedGames).toBe(state.archivedGames);
 });
 it.each(cases.filter(([_day,,deadline])=>deadline.includes('T06:')))('%s midnight stays on the named night through expiry, reread and another +5',(_day,date,deadline)=>{
  const end=Date.parse(deadline),state=open(iso(end-60000));
  expect(worldBarClosing(state,iso(end))).toEqual({date,deadline});expect(closingCountdown(worldBarClosing(state,iso(end)),end)).toMatchObject({closed:true,text:'00:00:00'});
  const first=extend(state,iso(end+60000)).state,reopened=decodeWorldBarState(JSON.parse(JSON.stringify(first)));
  expect(projectWorldBar(reopened,2,actor,iso(end+420000)).closing).toEqual(first.closing);
  const next=extend(reopened,iso(end+420000)).state;expect(next.closing).toEqual({date,deadline:iso(end+720000)});
  expect(projectWorldBar(next,3,actor,iso(end+420000)).summary.date).toBe(iso(end+43200000).slice(0,10));
 });
 it('Sunday closing remains Sunday after Monday midnight, then uses Monday at the existing 07:00 boundary',()=>{
  expect(worldBarClosing(null,'2026-11-23T06:10:00Z')).toEqual({date:'2026-11-22',deadline:'2026-11-23T05:00:00.000Z'});
  expect(worldBarClosing(null,'2026-11-23T13:00:00Z')).toEqual({date:'2026-11-23',deadline:'2026-11-24T05:00:00.000Z'});
 });
 it('does not relabel an already expired extension as the new calendar night',()=>{
  const state=open('2026-11-18T05:58:00Z');state.closing={date:'2026-11-17',deadline:'2026-11-18T06:05:00.000Z'};
  expect(worldBarClosing(state,'2026-11-18T06:06:00Z')).toEqual(state.closing);
  expect(extend(state,'2026-11-18T06:06:00Z').state.closing).toEqual({date:'2026-11-17',deadline:'2026-11-18T06:11:00.000Z'});
 });
 it('preserves explicit legacy staff choices even when the new weekday default closes later',()=>{
  const state=open('2026-11-18T04:50:00Z');state.closing={date:'2026-11-17',deadline:'2026-11-18T05:05:00.000Z'};const before=structuredClone(state);
  expect(decodeWorldBarState(state)).toEqual(before);expect(worldBarClosing(state,'2026-11-18T05:06:00Z')).toEqual(state.closing);expect(state).toEqual(before);
 });
 it('keeps an active explicit extension beyond the operating boundary until it ends',()=>{
  const state=open('2026-11-18T05:50:00Z');state.closing={date:'2026-11-17',deadline:'2026-11-18T13:10:00.000Z'};
  expect(worldBarClosing(state,'2026-11-18T13:05:00Z')).toEqual(state.closing);
  expect(worldBarClosing(state,'2026-11-18T13:11:00Z')).toEqual({date:'2026-11-18',deadline:'2026-11-19T05:00:00.000Z'});
 });
 it('handles the year rollover without changing reporting windows, game identity or calendar counts',()=>{
  const state=open('2027-01-01T05:59:00Z'),before=structuredClone(state),view=projectWorldBar(state,1,actor,'2027-01-01T06:01:00Z');
  expect(view.closing).toEqual({date:'2026-12-31',deadline:'2027-01-01T06:00:00.000Z'});expect(view.summary.date).toBe('2027-01-01');expect(view.game?.id).toBe(state.game.id);expect(state).toEqual(before);
  expect(worldBarWindow('2026-12-31')).toMatchObject({from:'2026-12-31T06:00:00.000Z',to:'2027-01-01T06:00:00.000Z'});
 });
});
