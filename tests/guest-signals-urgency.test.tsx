import React,{StrictMode} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {GuestSignalsUrgency} from '@/components/GuestSignalsUrgency';
const session=vi.hoisted(()=>({user:{id:'user-a'},profile:{properties:'ALL',permissions:'ALL'} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:any)=><a {...props}>{children}</a>}));
let view:ReactTestRenderer|undefined;
type Props=React.ComponentProps<typeof GuestSignalsUrgency>;
const props=(count:number|null|undefined=2):Props=>({count,attention:count,current:true,items:[{id:'already-seen',title:'Anonymous concern',severity:'ATTENTION',status:'WATCHING'}]});
const render=async(value:Props=props())=>act(async()=>{view=create(<GuestSignalsUrgency {...value}/>)});
const update=async(value:Props=props())=>act(async()=>{view!.update(<GuestSignalsUrgency {...value}/>)});
const dot=()=>view!.root.findByProps({'data-guest-signals-dot':true});
const text=()=>JSON.stringify(view!.toJSON());
beforeEach(()=>{
 session.user={id:'user-a'};session.profile={properties:'ALL',permissions:'ALL'};session.verification='AUTHENTICATED';
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{get localStorage(){throw Error('Attention memory must not be accessed')},get matchMedia(){throw Error('Reduced motion is handled by CSS')}});
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Visual motion must not request data')}));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
describe('current ATTENTION/CRITICAL Guest Signals repeating dot',()=>{
 it('uses the complete canonical attention count, not the total or visible-row severities',async()=>{
  await render({...props(6),attention:1,items:[{title:'Newest info',severity:'INFO',status:'ACTIVE'}]});
  expect(text()).toContain('1 guest signal needs attention');expect(text()).not.toContain('6 guest signals need attention');
  await update({...props(6),attention:0,items:[{title:'Older retained title',severity:'ATTENTION',status:'WATCHING'}]});expect(view!.toJSON()).toBeNull();
 });
 it.each([undefined,null,-1,0.5,Number.NaN,3])('cannot invent attention from an unavailable or invalid aggregate %s',async attention=>{
  await render({...props(2),attention});expect(view!.toJSON()).toBeNull();
 });
 it('preserves authorized count, copy, existing Review route and decorative dot',async()=>{
  await render();expect(text()).toContain('2 guest signals need attention');expect(text()).toContain('ACTION REQUIRED');
  expect(view!.root.findByType('a').props.href).toBe('/operations/signals');expect(dot().props['aria-hidden']).toBe('true');
  expect(dot().props.onAnimationEnd).toBeUndefined();expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps the same animated element during ordinary polls, copy changes and count changes',async()=>{
  await render();const first=dot();await update({...props(),items:[{id:'already-seen',title:'Updated copy',severity:'ATTENTION',status:'WATCHING'}]});expect(dot()).toBe(first);
  await update(props(3));expect(dot()).toBe(first);expect(text()).toContain('3 guest signals need attention');
 });
 it('does not require stable IDs, new IDs or writable browser storage',async()=>{
  await render({...props(1),items:[{title:'Anonymous concern',severity:'ATTENTION',status:'WATCHING'}]});expect(text()).toContain('1 guest signal needs attention');expect(dot()).toBeTruthy();
  await update({...props(2),items:[]});expect(text()).toContain('2 guest signals need attention');expect(dot()).toBeTruthy();expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps the effect available after navigation or refresh remount, independent of historical attention memory',async()=>{
  await render();const cls=dot().props.className;await act(async()=>view!.unmount());await render();expect(dot().props.className).toBe(cls);
 });
 it.each([0,-1,0.5,null,Number.NaN])('does not show Action Required for invalid or empty count %s',async count=>{
  await render(props(count));expect(view!.toJSON()).toBeNull();
 });
 it('does not show unknown/unavailable/retained data as current and recovers when genuine current data returns',async()=>{
  await render({...props(),current:false});expect(view!.toJSON()).toBeNull();await update({...props(),count:undefined});expect(view!.toJSON()).toBeNull();
  await update(props());expect(text()).toContain('2 guest signals need attention');await update({...props(),current:false});expect(view!.toJSON()).toBeNull();
 });
 it('preserves verified identity, property and existing Review authorization boundaries',async()=>{
  session.verification='VERIFICATION_UNAVAILABLE';await render();expect(view!.toJSON()).toBeNull();
  session.verification='AUTHENTICATED';session.profile={properties:['elsewhere'],permissions:'ALL'};await update();expect(view!.toJSON()).toBeNull();
  session.profile={properties:['8335835769864192'],permissions:['STAFF_OVERVIEW_VIEW']};await update();expect(text()).toContain('ACTION REQUIRED');expect(view!.root.findAllByType('a')).toHaveLength(0);
 });
 it('has no effect-driven attention state even during StrictMode checks',async()=>{
  await act(async()=>{view=create(<StrictMode><GuestSignalsUrgency {...props()}/></StrictMode>)});expect(dot()).toBeTruthy();expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps the attention label and count accessible without repeatedly announcing decorative motion',async()=>{
  await render();
  expect(dot().props['aria-hidden']).toBe('true');
  expect(view!.root.findByProps({'data-guest-signals-urgency':true}).props['aria-label']).toBe('Action required · 2 guest signals need attention');
  expect(view!.root.findAll(node=>node.props['aria-live']||node.props.role==='alert')).toHaveLength(0);
  expect(view!.root.findByType('strong').children.join('')).toBe('ACTION REQUIRED');
  expect(view!.root.findByType('a').children.join('')).toBe('Review →');
 });
});
