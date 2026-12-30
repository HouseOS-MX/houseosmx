import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {OwnerEom} from '@/app/tools/reports/OwnerEom';

const request=vi.fn();
const base='https://houseos.invalid/tools/reports?report=OWNER_EOM';
const periods=['2026-11','2026-09'];
const response=(period=periods[0])=>Response.json({ok:true,periods,report:{
  period,version:2,sections:['revenue','profit','rooms','bar','events','guests','operations','learning'].map(id=>({
    id,title:id,headline:{label:id,value:period==='2026-11'?'MX$123':'MX$456'},metrics:[],source:'Saved records'
  }))
}});
let view:ReactTestRenderer;
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('window',{location:{href:base},history:{state:null,replaceState:vi.fn()},print:vi.fn()});
  request.mockReset();vi.stubGlobal('fetch',request);
});
afterEach(async()=>{
  if(view)await act(async()=>view.unmount());
  vi.unstubAllGlobals();
});
const mount=async(canPrint=false)=>act(async()=>{
  view=create(<OwnerEom canPrint={canPrint} previousMonth="2026-11"/>);
});
const button=(caption:string)=>view.root.findAllByType('button').find(b=>b.children.join('')===caption);
const click=async(caption:string)=>act(async()=>{button(caption)!.props.onClick()});
const has=(text:string)=>JSON.stringify(view.toJSON()).includes(text);

it('links to the last completed calendar month before the first close and recovers after sign-off',async()=>{
  request.mockResolvedValueOnce(Response.json({ok:true,periods:[],report:null})).mockResolvedValueOnce(response());
  await mount();
  expect(has('No closed month yet')).toBe(true);
  expect(view.root.findByType('a').props.href).toBe('/operations/money?tab=pnl&period=2026-11');
  expect(view.root.findAllByType('select')).toHaveLength(0);
  await click('Refresh');
  expect(has('MX$123')).toBe(true);
  expect(button('Print / Save PDF')).toBeUndefined();
});
it('keeps the selected month through refresh and removes financial details immediately on a failed read',async()=>{
  request.mockResolvedValueOnce(response()).mockResolvedValueOnce(response(periods[1]))
    .mockResolvedValueOnce(Response.json({ok:false,error:'Access denied'},{status:403}));
  await mount(true);
  await click('Print / Save PDF');
  expect(window.print).toHaveBeenCalledOnce();
  await click('Expand all');
  expect(view.root.findByProps({id:'eom-details-profit'}).props.hidden).toBe(false);
  await act(async()=>view.root.findByType('select').props.onChange({target:{value:periods[1]}}));
  expect(has('MX$456')).toBe(true);
  expect(has('MX$123')).toBe(false);
  expect(window.history.replaceState).toHaveBeenLastCalledWith(null,'',expect.objectContaining({href:base+'&eomMonth=2026-09'}));
  await click('Refresh');
  expect(request.mock.calls[2][0]).toBe('/api/reports/owner-eom?period=2026-09');
  expect(has('Access denied')).toBe(true);
  expect(has('MX$456')).toBe(false);
  expect(button('Print / Save PDF')).toBeUndefined();
});
it('withholds a response for a different month opened from a direct link',async()=>{
  window.location.href=base+'&eomMonth=2026-09';
  request.mockResolvedValueOnce(response());
  await mount();
  expect(has('MX$123')).toBe(false);
  expect(view.root.findByProps({role:'alert'})).toBeDefined();
});
