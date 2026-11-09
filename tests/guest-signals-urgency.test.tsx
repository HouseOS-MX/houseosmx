import React,{StrictMode} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {GuestSignalsUrgency} from '@/components/GuestSignalsUrgency';
import {claimGuestSignalAttention,guestSignalAttentionKey} from '@/lib/guest-signals-attention';
import type {GuestSignalSummary} from '@/domain/guest-experience-pulse';
const session=vi.hoisted(()=>({user:{id:'user-a'},profile:{properties:'ALL',permissions:'ALL'} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:any)=><a {...props}>{children}</a>}));
let view:ReactTestRenderer|undefined,values:Map<string,string>,storage:Pick<Storage,'getItem'|'setItem'>,reduced=false;
let change:()=>void=()=>{};
const items=(...ids:string[]):GuestSignalSummary[]=>ids.map(id=>({id,title:'Anonymous concern',severity:'ATTENTION',status:'WATCHING'}));
type UrgencyProps=React.ComponentProps<typeof GuestSignalsUrgency>;
const props=(ids=['a','b']):UrgencyProps=>({items:items(...ids),count:ids.length,current:true});
const render=async(value:UrgencyProps=props())=>act(async()=>{view=create(<GuestSignalsUrgency {...value}/>)});
const update=async(value:UrgencyProps=props())=>act(async()=>{view!.update(<GuestSignalsUrgency {...value}/>)});
const dot=()=>view!.root.findByProps({'data-guest-signals-dot':true});
const finish=async()=>act(async()=>dot().props.onAnimationEnd());
const text=()=>JSON.stringify(view!.toJSON());
beforeEach(()=>{
 values=new Map();storage={getItem:vi.fn(key=>values.get(key)??null),setItem:vi.fn((key,value)=>{values.set(key,value)})};reduced=false;change=()=>{};
 session.user={id:'user-a'};session.profile={properties:'ALL',permissions:'ALL'};session.verification='AUTHENTICATED';
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{localStorage:storage,matchMedia:()=>({get matches(){return reduced},addEventListener:(_:string,fn:()=>void)=>{change=fn},removeEventListener:vi.fn()})});
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
describe('Guest Signals urgency display and attention memory',()=>{
 it('shows the authorized dynamic count and existing Review route; only the dot carries pulse state',async()=>{
  await render();expect(text()).toContain('2 active guest concerns');expect(view!.root.findByType('a').props.href).toBe('/operations/signals');expect(view!.root.findByType('a').props.prefetch).toBeUndefined();expect(dot().props['data-pulsing']).toBe(true);
  expect([...values.keys()]).toEqual([guestSignalAttentionKey('user-a','8335835769864192')]);expect([...values.values()]).toEqual(['["a","b"]']);expect([...values.values()].join('')).not.toContain('Anonymous concern');
  await finish();expect(dot().props['data-pulsing']).toBe(false);
 });
 it('does not re-pulse for polling, changed copy/status/order, unmount/navigation or refresh remount',async()=>{
  await render();await finish();await update({...props(['b','a']),items:items('b','a').map(row=>({...row,title:'Updated wording',status:'ACTIVE'}))});expect(dot().props['data-pulsing']).toBe(false);expect(storage.setItem).toHaveBeenCalledTimes(1);
  await act(async()=>view!.unmount());await render();expect(dot().props['data-pulsing']).toBe(false);expect(storage.setItem).toHaveBeenCalledTimes(1);
 });
 it('notices a new stable ID even when count and wording stay the same; returning IDs stay remembered',async()=>{
  await render();await finish();await update(props(['a','new']));expect(dot().props['data-pulsing']).toBe(true);await finish();await update(props(['a','b']));expect(dot().props['data-pulsing']).toBe(false);expect([...values.values()]).toEqual(['["a","b","new"]']);
 });
 it('partitions by authenticated user and property, while a role change alone never repeats attention',async()=>{
  await render();await finish();session.profile={properties:'ALL',permissions:['OPERATIONS_VIEW']};await update();expect(dot().props['data-pulsing']).toBe(false);
  session.user={id:'user-b'};await update();expect(dot().props['data-pulsing']).toBe(true);await finish();
  await act(async()=>view!.update(<GuestSignalsUrgency {...props()} propertyId="other-property"/>));expect(dot().props['data-pulsing']).toBe(true);expect(values.size).toBe(3);
 });
 it.each([false,true])('keeps zero, unavailable and retained states unchanged (reduced %s)',async motion=>{
  reduced=motion;await render({items:items('a'),count:1,current:false});expect(view!.toJSON()).toBeNull();expect(values.size).toBe(0);
  await update(props([]));expect(view!.toJSON()).toBeNull();await update({items:[],count:null,current:true});expect(view!.toJSON()).toBeNull();
 });
 it('uses singular copy and never guesses IDs from duplicate titles or indexes',async()=>{await render({items:[{title:'Anonymous concern',severity:'ATTENTION',status:'WATCHING'}],count:1,current:true});expect(text()).toContain('1 active guest concern');expect(dot().props['data-pulsing']).toBe(false);expect(values.size).toBe(0)});
 it('requires verified identity/property and preserves existing detail navigation restrictions',async()=>{
  session.verification='VERIFICATION_UNAVAILABLE';await render();expect(view!.toJSON()).toBeNull();session.verification='AUTHENTICATED';session.profile={properties:['not-apapacho'],permissions:'ALL'};await update();expect(view!.toJSON()).toBeNull();expect(values.size).toBe(0);
  session.profile={properties:['8335835769864192'],permissions:['STAFF_OVERVIEW_VIEW']};await update();expect(text()).toContain('ACTION REQUIRED');expect(view!.root.findAllByType('a')).toHaveLength(0);
 });
 it('remembers without animation under reduced motion and does not replay after preference changes',async()=>{
  reduced=true;await render();expect(dot().props['data-pulsing']).toBe(false);expect(values.size).toBe(1);reduced=false;await act(async()=>change());await update();expect(dot().props['data-pulsing']).toBe(false);
  await update(props(['a','new']));expect(dot().props['data-pulsing']).toBe(true);reduced=true;await act(async()=>change());expect(dot().props['data-pulsing']).toBe(false);reduced=false;await act(async()=>change());expect(dot().props['data-pulsing']).toBe(false);
 });
 it('keeps the line usable and steady when storage operations or the storage getter fail',async()=>{
  vi.mocked(storage.setItem).mockImplementation(()=>{throw Error('Denied')});await render();expect(text()).toContain('ACTION REQUIRED');expect(dot().props['data-pulsing']).toBe(false);
  await act(async()=>view!.unmount());vi.stubGlobal('window',{get localStorage(){throw Error('Denied')},matchMedia:()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()})});await render();expect(dot().props['data-pulsing']).toBe(false);
 });
 it('does not cancel or replay the initial burst under StrictMode effect checks',async()=>{await act(async()=>{view=create(<StrictMode><GuestSignalsUrgency {...props()}/></StrictMode>)});expect(dot().props['data-pulsing']).toBe(true);expect(storage.setItem).toHaveBeenCalledTimes(1)});
 it('keeps corrupt memory steady without claiming old concerns are newly shown',()=>{values.set('bad','{invalid');expect(claimGuestSignalAttention(storage,'bad',['a'])).toBe(false);expect(claimGuestSignalAttention(storage,'bad',['a'])).toBe(false);values.set('invalid','{}');expect(claimGuestSignalAttention(storage,'invalid',['a'])).toBe(false)});
});
