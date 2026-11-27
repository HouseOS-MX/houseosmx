import {describe,it,expect} from 'vitest';
import {requestOverviewSource} from '@/lib/use-overview-source';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import {readOperationalOverview,mergeOperationalProgress} from '@/lib/overview-operational-response';
import {SourceAuthorizationError} from '@/lib/client-security-context';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';

const fixture=()=>overviewOperationalFixture({date:'2026-11-09',asOf:'2026-11-09T18:00:00Z'});
const stream=(rows:unknown[],width=13)=>{const bytes=new TextEncoder().encode(rows.map(row=>JSON.stringify(row)).join('\n')+'\n');return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=width)c.enqueue(bytes.slice(i,i+width));c.close()}}),{headers:{'content-type':'application/x-ndjson'}})};
describe('authorized progressive saved Overview response',()=>{
 it('reads complete frames across arbitrary byte boundaries and confirms only the final response',async()=>{const value=fixture(),partial={...value,pendingSections:['context'] as const},seen:unknown[]=[];const result=await readOperationalOverview(stream([{type:'sections',value:partial},{type:'complete',value}]),v=>seen.push(v));expect(seen).toHaveLength(1);expect(result).toEqual(value);});
 it('keeps original confirmed sections while a different section refreshes',()=>{const before=fixture(),incoming={...fixture(),pendingSections:['condition','context','countries'] as Array<'condition'|'context'|'countries'>};incoming.coverage={...incoming.coverage,asOf:'2026-11-09T18:05:00Z'};const result=mergeOperationalProgress(before,incoming);expect(result.condition).toBe(before.condition);expect(result.context).toBe(before.context);expect(result.countries.asOf).toBe(before.countries.asOf);expect(result.coverage.asOf).toBe('2026-11-09T18:05:00Z');expect(result.pendingSections).toEqual([]);});
 it('does not carry facts across an operating-date boundary',()=>{const previous=fixture(),incoming={...fixture(),operatingDate:'2026-11-10',pendingSections:['context'] as Array<'context'>};expect(mergeOperationalProgress(previous,incoming)).toBe(incoming);});
 it('preserves an earlier independently delivered section when the next core frame is still waiting for it',()=>{const first={...fixture(),pendingSections:['today','context'] as Array<'today'|'context'>},next={...fixture(),pendingSections:['programming','coverage','context'] as Array<'programming'|'coverage'|'context'>};const result=mergeOperationalProgress(first,next);expect(result.coverage).toBe(first.coverage);expect(result.programming).toBe(first.programming);expect(result.pendingSections).toEqual(['context']);});
 it('rejects an incomplete stream instead of confirming an empty or complete result',async()=>{await expect(readOperationalOverview(stream([{type:'sections',value:fixture()}]),()=>{})).rejects.toThrow('before confirmation');});
 it.each([401,403])('propagates late authorization denial %s to the existing security boundary',async status=>{await expect(readOperationalOverview(stream([{type:'error',status,error:'Access revoked'}]),()=>{})).rejects.toBeInstanceOf(SourceAuthorizationError);});
 it('rejects another property before publishing any frame',async()=>{const seen:unknown[]=[];await expect(readOperationalOverview(stream([{type:'sections',value:{...fixture(),propertyId:'other-property'}}]),v=>seen.push(v))).rejects.toThrow('property');expect(seen).toEqual([]);});
 it('keeps legacy JSON responses compatible',async()=>{const value=fixture();expect(await readOperationalOverview(Response.json(value),()=>{})).toEqual(value);});
 it('merges compact results without erasing pending metrics or changing original section clocks',async()=>{
  const value=fixture(),first={...value,pendingSections:['countries','priorities','context'] as Array<'countries'|'priorities'|'context'>},countries={...value.countries,data:{countries:[{code:'MX',name:'Mexico',count:3}],representedGuests:3,totalGuests:3,unknownGuests:0,uniqueCountries:1}},patch={ok:true,propertyId:value.propertyId,operatingDate:value.operatingDate,operatingDateConfirmed:value.operatingDateConfirmed,calendarDate:value.calendarDate,asOf:value.asOf,key:'countries',section:countries},seen:typeof value[]=[];
  const result=await readOperationalOverview(stream([{type:'sections',value:first},{type:'sections',value:patch},{type:'sections',value:first},{type:'complete',value:{...value,countries}}]),v=>seen.push(v));
  expect(seen[1].countries).toEqual(countries);expect(seen[2].countries).toEqual(countries);expect(seen[2].pendingSections).toEqual(['priorities','context']);expect(result).toEqual({...value,countries});
 });
 it.each(['duplicate','wrong-date','wrong-calendar','wrong-read','unknown-key','missing-section','before-core'] as const)('rejects compact %s evidence instead of overwriting confirmed values',async fault=>{
  const value=fixture(),first={...value,pendingSections:['countries'] as Array<'countries'>},patch:Record<string,unknown>={ok:true,propertyId:value.propertyId,operatingDate:value.operatingDate,operatingDateConfirmed:value.operatingDateConfirmed,calendarDate:value.calendarDate,asOf:value.asOf,key:'countries',section:value.countries};
  if(fault==='wrong-date')patch.operatingDate='2026-11-10';if(fault==='wrong-calendar')patch.calendarDate='2026-11-10';if(fault==='wrong-read')patch.asOf='2026-11-09T18:00:01Z';if(fault==='unknown-key')patch.key='context';if(fault==='missing-section')delete patch.section;
  const rows=[...(fault==='before-core'?[]:[{type:'sections',value:first}]),{type:'sections',value:patch},...(fault==='duplicate'?[{type:'sections',value:patch}]:[]),{type:'complete',value}];
  await expect(readOperationalOverview(stream(rows),()=>{})).rejects.toThrow('section');
 });
 it('broadcasts coalesced progress, keeps a remaining reader alive and cancels the last obsolete reader',async()=>{
  clearClientSecurity();establishClientSecurity({id:'isolated-reader',role:'Owner'},null);const a=new AbortController(),b=new AbortController(),seenA:unknown[]=[],seenB:unknown[]=[];let emit!:(value:number)=>void,upstream!:AbortSignal,starts=0;
  const loader=(signal:AbortSignal,publish:(value:number)=>void)=>{starts++;upstream=signal;emit=publish;return new Promise<number>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('upstream cancelled')),{once:true}))};
  const first=requestOverviewSource('isolated-progress-cancel',loader,undefined,{signal:a.signal,onProgress:v=>seenA.push(v)}),second=requestOverviewSource('isolated-progress-cancel',loader,undefined,{signal:b.signal,onProgress:v=>seenB.push(v)});
  const rejectedA=expect(first).rejects.toBeDefined(),rejectedB=expect(second).rejects.toBeDefined();emit(7);expect(starts).toBe(1);expect(seenA).toEqual([7]);expect(seenB).toEqual([7]);a.abort();await rejectedA;expect(upstream.aborted).toBe(false);emit(8);expect(seenA).toEqual([7]);expect(seenB).toEqual([7,8]);b.abort();await rejectedB;expect(upstream.aborted).toBe(true);expect(await requestOverviewSource('isolated-progress-cancel',async()=>9)).toBe(9);clearClientSecurity();
 });
});
