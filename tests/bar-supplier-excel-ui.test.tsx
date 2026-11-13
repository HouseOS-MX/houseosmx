import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const fixture=vi.hoisted(()=>({write:vi.fn()}));
vi.mock('@/domain/bar-supplier-excel',()=>({supplierOrderWorkbook:fixture.write}));
import {BarSupplierOrder} from '@/components/BarSupplierOrder';
import type {BarOrder} from '@/domain/bar-replenishment';
let renderer:ReactTestRenderer|undefined;
const click=vi.fn(),revoke=vi.fn(),createURL=vi.fn(()=> 'blob:isolated-excel'),fetch=vi.fn();
const value={deliveryDate:'2026-11-17',status:'DRAFT',sourceAsOf:'2026-11-12T18:00:00Z',sourceFreshness:'STALE',lines:[{uuid:'synthetic',name:'Synthetic lager',current:3,par:4,quantity:1,unit:'boxes',purchaseQuantity:1,purchaseUnit:'boxes',unitCost:10,purchaseAmount:10,warnings:[],supplier:{uuid:'synthetic-supplier',name:'Synthetic supplier'}}]} as BarOrder;
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',fetch);vi.stubGlobal('URL',{createObjectURL:createURL,revokeObjectURL:revoke});vi.stubGlobal('document',{createElement:()=>({click})});fixture.write.mockReset();click.mockClear();revoke.mockClear();createURL.mockClear();fetch.mockClear();});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.runAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});
async function mount(){await act(async()=>{renderer=create(<BarSupplierOrder order={value} received={{}} quantities={{}} setQuantity={()=>{}} disabled={false} canManage={false}/>);});}
const button=()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Download Excel')!;
it('downloads true XLSX bytes with correct MIME through the existing read-only supplier action and truthful feedback',async()=>{
 fixture.write.mockResolvedValue({bytes:new Uint8Array([80,75]),mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',fileName:'synthetic.xlsx'});await mount();await act(async()=>{button().props.onClick();});
 expect(fixture.write).toHaveBeenCalledWith(value,'id:synthetic-supplier');expect(createURL.mock.calls[0][0].type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');expect(click).toHaveBeenCalledTimes(1);expect(JSON.stringify(renderer!.toJSON())).toContain('Excel workbook downloaded');expect(fetch).not.toHaveBeenCalled();expect(value.status).toBe('DRAFT');
});
it('shows generation failure without a download, saved-state mutation or network call',async()=>{
 fixture.write.mockRejectedValue(Error('Isolated workbook generation failure'));const before=JSON.stringify(value);await mount();await act(async()=>{button().props.onClick();});expect(click).not.toHaveBeenCalled();expect(JSON.stringify(renderer!.toJSON())).toContain('Excel export failed. The saved order is unchanged');expect(button().props.disabled).toBe(false);expect(JSON.stringify(value)).toBe(before);expect(fetch).not.toHaveBeenCalled();
});
