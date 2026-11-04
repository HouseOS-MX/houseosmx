import {describe,expect,it} from 'vitest';
import {applyToolsDelta,toolsDelta,toolsWriteBody} from '@/domain/tools-write';
describe('existing Tools PUT bounded record transport',()=>{
 it('edits one row without resending a >4.5MB document',()=>{const before={eventPlans:[{id:'one',notes:'before'},{id:'history',notes:'x'.repeat(4_777_402)}],people:[{id:'person',name:'retained'}]},next={...before,eventPlans:[{id:'one',notes:'after'},before.eventPlans[1]]};const body=toolsWriteBody(before,next,12);expect(Buffer.byteLength(body)).toBeLessThan(250);expect(JSON.parse(body)).not.toHaveProperty('state');expect(applyToolsDelta(before,JSON.parse(body).toolsDelta)).toEqual(next);expect(before.eventPlans[0].notes).toBe('before');});
 it('retains array ordering for prepends, removals and reorders',()=>{const before={items:[{id:'a',value:1},{id:'b',value:2},{id:'c',value:3}]};for(const items of [[{id:'new'},...before.items],[before.items[2],before.items[0]],[{id:'a',value:4},before.items[1],before.items[2]],[]]){const next={items};expect(applyToolsDelta(before,toolsDelta(before,next))).toEqual(next);}});
 it('round-trips object fields, scalar arrays and new collections',()=>{const before={schedulePublications:{a:'DRAFT'},codes:['1'],items:[]},next={...before,schedulePublications:{a:'PUBLISHED'},codes:['1','2'],items:[{id:'new',x:0}],newRows:[{id:'added'}]};expect(applyToolsDelta(before,toolsDelta(before,next))).toEqual(next);});
 it('does not resend untouched records or leak them into the changed-row request',()=>{const before={items:[{id:'public',value:1},{id:'hidden',secret:'PRIVATE'}]},next={items:[{id:'public',value:2},before.items[1]]};const body=toolsWriteBody(before,next,2);expect(body).not.toContain('PRIVATE');expect(body).not.toContain('hidden');});
 it('retains initialization compatibility but bounds its size',()=>{expect(JSON.parse(toolsWriteBody({}, {items:[]},0))).toEqual({state:{items:[]},expectedRevision:0});expect(()=>toolsWriteBody({}, {notes:'x'.repeat(4_000_001)},0)).toThrow('Nothing was sent');});
 it('rejects an oversized individual change before sending it',()=>{expect(()=>toolsWriteBody({items:[]},{items:[{id:'huge',notes:'x'.repeat(4_000_001)}]},1)).toThrow('Nothing was sent');});
 it('does not silently delete top-level collections',()=>{expect(()=>toolsDelta({items:[]},{})).toThrow('Invalid Tools');});
 it.each([
  null,{}, {fields:{},collections:{},extra:1},
  {fields:{items:[]},collections:{items:{upsert:[],removeIds:[]}}},
  {fields:{},collections:{items:{upsert:[{id:'a'},{id:'a'}],removeIds:[]}}},
  {fields:{},collections:{items:{upsert:[],removeIds:['missing']}}},
  {fields:{},collections:{items:{upsert:[{id:'a'}],removeIds:['a']}}},
  {fields:{},collections:{items:{upsert:[],removeIds:[],order:['a','a']}}},
  {fields:{},collections:{items:{upsert:[],removeIds:[],order:['a','missing']}}},
  JSON.parse('{"fields":{"__proto__":{"polluted":true}},"collections":{}}')
 ])('rejects malformed deltas atomically %#',input=>{const before={items:[{id:'a',value:1},{id:'b',value:2}]},copy=JSON.stringify(before);expect(()=>applyToolsDelta(before,input)).toThrow();expect(JSON.stringify(before)).toBe(copy);expect(({} as {polluted?:boolean}).polluted).toBeUndefined();});
});
