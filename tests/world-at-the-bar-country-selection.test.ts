import {describe,expect,it} from 'vitest';
const Game=await import(new URL('../public/world-at-the-bar-game.mjs',import.meta.url).href);
const Context=await import(new URL('../public/world-at-the-bar-context.mjs',import.meta.url).href);
const now='2026-10-23T18:00:00Z';
const rows=(size:number)=>Game.DIRECTORY.slice(0,size).map((row:any,index:number)=>({...row,count:size-index}));
const snapshot=(countries:any[])=>({ok:true,retained:true,date:'2026-10-23',nationalityConfirmedAt:now,guestCountriesRepresented:{countries,uniqueCountries:countries.length,representedGuests:countries.reduce((sum,row)=>sum+row.count,0),totalGuests:countries.reduce((sum,row)=>sum+row.count,0)+2,unknownGuests:2}});
const codes=(selected:any[])=>selected.map(row=>row.code);
const select=(state:any,payload:any)=>{const context=Context.houseContext(payload,now);return Game.quickCountries(state,context.countries,context.status==='RETAINED')};

describe('World at the Bar complete current country selection',()=>{
 it.each([18,21,80,249])('offers all %i represented countries without an arbitrary cap',size=>{
  const countries=rows(size),state=Game.blank(now);
  expect(codes(select(state,snapshot([...countries].reverse())))).toEqual(codes(countries));
 });
 it('sorts actual guest counts descending with stable country-name ties',()=>{
  const countries=[{code:'MX',count:2},{code:'US',count:9},{code:'DE',count:2}];
  expect(codes(select(Game.blank(now),snapshot(countries)))).toEqual(['US','DE','MX']);
 });
 it('keeps every represented country ahead of pins, with no duplicates or displacement',()=>{
  const countries=rows(21);let state=Game.blank(now);
  for(const row of Game.DIRECTORY.slice(0,40))state=Game.pin(state,row.code);
  const selected=select(state,snapshot(countries));
  expect(codes(selected).slice(0,21)).toEqual(codes(countries));
  expect(new Set(codes(selected)).size).toBe(selected.length);
  expect(selected).toHaveLength(40);
 });
 it('does not fill a valid small snapshot with unrepresented defaults',()=>{
  expect(codes(select(Game.blank(now),snapshot([{code:'IS',count:3}])))).toEqual(['IS']);
 });
 it('keeps authoritative zero distinct from unavailable, without inventing in-house defaults',()=>{
  const state=Game.pin(Game.blank(now),'PR');
  expect(codes(select(state,snapshot([])))).toEqual(['PR']);
  expect(select(Game.blank(now),snapshot([]))).toEqual([]);
 });
 it.each([null,{ok:false},{...snapshot(rows(18)),retained:false},{...snapshot(rows(18)),date:'2026-10-22'}])('uses pins and defaults only as manual fallback for invalid context',payload=>{
  const state=Game.pin(Game.blank(now),'PR'),selected=select(state,payload);
  expect(codes(selected)).toEqual(['PR',...Game.DEFAULTS]);
  expect(Context.houseContext(payload,now).countries).toEqual([]);
 });
 it('does not let explicitly unavailable stale rows leak into fallback selections',()=>{
  expect(codes(Game.quickCountries(Game.blank(now),[{code:'IS',count:100}],false))).toEqual(Game.DEFAULTS);
 });
 it('preserves aggregate reconciliation rejection before selection',()=>{
  const payload=snapshot(rows(21));payload.guestCountriesRepresented.representedGuests++;
  expect(codes(select(Game.blank(now),payload))).toEqual(Game.DEFAULTS);
 });
 it('reprojects added and removed countries without changing any game or archive bytes',()=>{
  let state=Game.addEntry(Game.blank(now),'MX',now,'original');state=Game.newGame(state,now);
  state=Game.addEntry(state,'GB',now,'current');state=Game.pin(state,'IS');
  const before=JSON.stringify(state),first=select(state,snapshot([{code:'MX',count:8}]));
  const second=select(state,snapshot([{code:'PR',count:4},{code:'IS',count:2}]));
  expect(codes(first)).toEqual(['MX','IS']);expect(codes(second)).toEqual(['PR','IS']);
  expect(JSON.stringify(state)).toBe(before);
  expect(Game.stats(state,now)).toMatchObject({total:1,today:2,monthTotal:2,archiveCount:1});
 });
 it('preserves pin/unpin for represented and visitor countries without adding drinks',()=>{
  const payload=snapshot([{code:'MX',count:4}]);let state=Game.pin(Game.blank(now),'PR');
  state=Game.pin(state,'MX');expect(codes(select(state,payload))).toEqual(['MX','PR']);
  state=Game.pin(state,'PR');expect(codes(select(state,payload))).toEqual(['MX']);
  state=Game.pin(state,'MX');expect(codes(select(state,payload))).toEqual(['MX']);
  expect(state.pinned).toEqual([]);expect(Game.stats(state,now).total).toBe(0);
 });
 it('keeps all retained house choices independent of manual totals without repeating them in the ribbon',()=>{
  const countries=rows(80),context=Context.houseContext(snapshot(countries),now),state=Game.blank(now);
  expect(context.countries).toHaveLength(80);
  expect(context.countries.map((row:any)=>row.code)).toEqual(countries.map((row:any)=>row.code));
  expect(Game.stats(state,now)).toMatchObject({total:0,today:0,monthTotal:0});
 });
});
