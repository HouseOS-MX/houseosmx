import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({active:false,allowed:true,observe:null as null|(()=>void),read:vi.fn()}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/money'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({verification:'AUTHENTICATED',user:{id:'synthetic-owner',role:'Owner'},profile:{id:'synthetic-owner',properties:['8335835769864192'],permissions:f.allowed?['OWNER_FINANCIAL_HEALTH']:[]}})}));
vi.mock('react-dom',()=>({createPortal:(node:React.ReactNode)=>node}));
import {FinancialHealthBridge} from '@/components/FinancialHealthBridge';
let renderer:ReactTestRenderer|undefined;
const read=(v:any):string=>Array.isArray(v)?v.map(read).join(''):v&&typeof v==='object'?read(v.children):v==null?'':String(v);
beforeEach(()=>{
 f.active=false;f.allowed=true;f.observe=null;f.read.mockReset();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 class Element {dataset={};insertAdjacentElement=vi.fn();remove=vi.fn()};const nav=new Element(),slot=new Element();
 vi.stubGlobal('HTMLElement',Element);vi.stubGlobal('document',{body:{},querySelectorAll:()=>[{textContent:'Revenue strategy',parentElement:nav}],querySelector:()=>f.active?slot:null,createElement:()=>new Element()});
 vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{fn();return 1});vi.stubGlobal('cancelAnimationFrame',()=>{});vi.stubGlobal('MutationObserver',class{constructor(fn:()=>void){f.observe=fn}observe(){}disconnect(){}});
 vi.stubGlobal('window',{setInterval:()=>1,clearInterval:()=>{}});vi.stubGlobal('fetch',f.read.mockImplementation(()=>new Promise(()=>{})));
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
it('does not insert the large Financial Health panel after the shared tab bar',async()=>{
 await act(async()=>{renderer=create(<FinancialHealthBridge/>)});expect(read(renderer!.toJSON())).not.toContain('Financial health');
 f.active=true;await act(async()=>f.observe?.());expect(read(renderer!.toJSON())).toContain('Financial health');
 f.active=false;await act(async()=>f.observe?.());expect(read(renderer!.toJSON())).not.toContain('Financial health');expect(f.read).toHaveBeenCalledTimes(1);
});
it('preserves the existing financial permission boundary and does not start a reader for denied users',async()=>{
 f.active=true;f.allowed=false;await act(async()=>{renderer=create(<FinancialHealthBridge/>)});expect(renderer!.toJSON()).toBe(null);expect(f.read).not.toHaveBeenCalled();
});
