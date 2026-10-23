import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {PublishedCalendarOwnerCorrection} from '@/components/PublishedCalendarOwnerCorrection';
const view=(owner='Prior owner',revision=1)=>({ok:true,eventId:'synthetic',title:'Synthetic celebration',date:'2026-10-23',owner,status:'PUBLISHED',planId:'plan-synthetic',planStatus:'PUBLISHED',revision,correction:revision>1?{id:'audit-synthetic',actor:'Actual executor',occurredAt:'2026-10-23T18:00:00Z',reason:'Confirmed correction',oldOwner:'Prior owner',newOwner:owner,beforeRevision:1,afterRevision:2}:null});
const response=(body:unknown,status=200)=>Response.json(body,{status});
let root:ReactTestRenderer;
beforeEach(()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;});
afterEach(()=>{act(()=>root?.unmount());vi.unstubAllGlobals();});
const button=(text:string)=>root.root.findAllByType('button').find(row=>row.children.join('')===text)!;
async function open(){await act(async()=>{await button('Correct Calendar Owner').props.onClick()});}
async function enter(){await act(async()=>{root.root.findByProps({'aria-label':'Replacement Calendar Owner'}).props.onChange({target:{value:'Jorge'}});root.root.findByProps({'aria-label':'Calendar Owner correction reason'}).props.onChange({target:{value:'Confirmed correction'}});root.root.findByProps({type:'checkbox'}).props.onChange({target:{checked:true}})});}
it('shows success only after independent canonical GET and refreshes shared Calendar truth',async()=>{
 let confirm!:(r:Response)=>void;const refresh=vi.fn(async()=>{}),fetch=vi.fn().mockResolvedValueOnce(response(view())).mockResolvedValueOnce(response({...view('Jorge',2),confirmed:true})).mockImplementationOnce(()=>new Promise(r=>{confirm=r}));vi.stubGlobal('fetch',fetch);
 await act(async()=>{root=create(<PublishedCalendarOwnerCorrection eventId="synthetic" owner="Prior owner" onConfirmed={refresh}/>)});await open();await enter();
 await act(async()=>{button('Save owner correction').props.onClick()});expect(root.root.findAllByProps({role:'status'})).toHaveLength(0);expect(refresh).not.toHaveBeenCalled();
 await act(async()=>{confirm(response(view('Jorge',2)))});expect(root.root.findByProps({role:'status'}).children.join('')).toContain('Canonical readback confirmed');expect(refresh).toHaveBeenCalledOnce();
 const request=JSON.parse(fetch.mock.calls[1][1].body);expect(request).toEqual({eventId:'synthetic',propertyId:'8335835769864192',expectedRevision:1,expectedOwner:'Prior owner',replacementOwner:'Jorge',reason:'Confirmed correction'});expect(fetch.mock.calls.every(call=>call[0]==='/api/events/synthetic/calendar-owner')).toBe(true);
});
it('keeps the entered draft on conflict and requires fresh review and explicit reconfirmation',async()=>{
 const fetch=vi.fn().mockResolvedValueOnce(response(view())).mockResolvedValueOnce(response({ok:false,error:'Calendar changed elsewhere'},409)).mockResolvedValueOnce(response(view('Other operator owner',4)));vi.stubGlobal('fetch',fetch);
 await act(async()=>{root=create(<PublishedCalendarOwnerCorrection eventId="synthetic" owner="Prior owner" onConfirmed={async()=>{}}/>)});await open();await enter();await act(async()=>{button('Save owner correction').props.onClick()});
 expect(root.root.findByProps({'aria-label':'Replacement Calendar Owner'}).props.value).toBe('Jorge');expect(root.root.findByProps({'aria-label':'Calendar Owner correction reason'}).props.value).toBe('Confirmed correction');expect(button('Save owner correction').props.disabled).toBe(true);expect(root.root.findAllByProps({role:'status'})).toHaveLength(0);
 await act(async()=>{button('Reload saved state for review').props.onClick()});expect(root.root.findByProps({type:'checkbox'}).props.checked).toBe(false);expect(button('Save owner correction').props.disabled).toBe(true);expect(root.root.findByProps({'aria-label':'Replacement Calendar Owner'}).props.value).toBe('Jorge');
});
it('does not report success when the save response and canonical readback disagree',async()=>{
 const refresh=vi.fn(async()=>{});vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(response(view())).mockResolvedValueOnce(response({...view('Jorge',2),confirmed:true})).mockResolvedValueOnce(response(view('Another owner',3))));
 await act(async()=>{root=create(<PublishedCalendarOwnerCorrection eventId="synthetic" owner="Prior owner" onConfirmed={refresh}/>)});await open();await enter();await act(async()=>{button('Save owner correction').props.onClick()});expect(root.root.findByProps({role:'alert'}).children.join('')).toContain('readback differ');expect(refresh).not.toHaveBeenCalled();expect(root.root.findAllByProps({role:'status'})).toHaveLength(0);
});
