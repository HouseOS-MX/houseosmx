import {describe,expect,it} from 'vitest';
import {sections} from '@/domain/house-manager-checklist';
import {checkIds,mergeDay,validChanges,validFields} from '@/domain/house-manager-day';

describe('Daily House Manager exceptions',()=>{
 const original={'bar-activity-1':'yes',closing:'Old observations','walkthrough-2':'yes'};
 it('accepts one independent reason per section without awarding a check or losing old observations',()=>{
  const changes=sections.map(({gapId})=>({id:gapId,before:'',after:'yes'}));
  expect(validChanges(changes)).toBe(true);
  const next=mergeDay(original,changes)!;
  expect(validFields(next)).toBe(true);
  expect(next).toMatchObject(original);
  expect(checkIds.filter(id=>next[id]==='yes')).toEqual(['walkthrough-2']);
 });
 it('merges different sections, protects conflicting reasons and permits clearing a note',()=>{
  const entry={...original,'gap-readiness':'Missing sheets'};
  expect(mergeDay(entry,[{id:'gap-readiness',before:'',after:'No time'}])).toBeNull();
  expect(mergeDay(entry,[{id:'gap-readiness',before:'Missing sheets',after:''}])).toEqual(original);
  expect(mergeDay(entry,[{id:'gap-walkthrough',before:'',after:'No time'}])).toEqual({...entry,'gap-walkthrough':'No time'});
  for(const entry of [{'gap-readiness':true},{'gap-readiness':'x'.repeat(12001)},{'gap-unknown':'text'}])expect(validFields(entry)).toBe(false);
 });
});
