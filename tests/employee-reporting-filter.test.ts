import {describe,expect,it} from 'vitest';
import {needsManager} from '@/domain/employees';

const editor={canSetReportsTo:true,managers:[
 {id:'gm',name:'General Manager',level:'Leadership' as const},
 {id:'hm',name:'House Manager',level:'House Manager' as const},
 {id:'ops',name:'Operations Manager',level:'OPS' as const}
]};
const staff={id:'desk',active:true,reportsTo:'',level:'Employee' as const};
describe('People · Needs manager',()=>{
 it('flags missing, unavailable and self references, without inferring a manager from the roster',()=>{
  expect(needsManager(staff,editor)).toBe(true);
  expect(needsManager({...staff,reportsTo:'retired'},editor)).toBe(true);
  expect(needsManager({...staff,level:'OPS',id:'ops',reportsTo:'ops'},editor)).toBe(true);
  for(const reportsTo of ['gm','hm','ops'])expect(needsManager({...staff,reportsTo},editor)).toBe(false);
 });
 it('keeps leadership, retired profiles and read-only views out of review',()=>{
  expect(needsManager({...staff,level:'Leadership'},editor)).toBe(false);
  expect(needsManager({...staff,active:false},editor)).toBe(false);
  expect(needsManager(staff,{...editor,canSetReportsTo:false})).toBe(false);
 });
 it('includes managers with missing links and respects House Manager reporting limits',()=>{
  expect(needsManager({...staff,id:'hm',level:'House Manager'},editor)).toBe(true);
  expect(needsManager({...staff,id:'ops',level:'OPS',reportsTo:'hm'},editor)).toBe(true);
  expect(needsManager({...staff,id:'hm',level:'House Manager',reportsTo:'ops'},editor)).toBe(false);
 });
});
