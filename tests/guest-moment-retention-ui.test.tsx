import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const model=vi.hoisted(()=>{
 const guest={reservationID:'SYN-R',guestID:'SYN-G',guestName:'SYNTHETIC ONLY',birthdayDate:'2026-10-29',birthdayInDays:0,birthdayToday:true,birthDate:'2000-10-29',checkIn:'2026-10-28',checkOut:'2026-10-30',status:'checked_in'};
 return {phase:'EXPIRED',authorized:true,guest,record:{key:'SYN-R:SYN-G',kind:'BIRTHDAY',reservationID:'SYN-R',guestID:'SYN-G',guestName:'SYNTHETIC ONLY',birthdayDate:'2026-10-29',status:'OBSERVING',personalizationRetention:'ALLOWED',observations:[] as {note:string}[]}};
});
vi.mock('react-dom',()=>({createPortal:(children:unknown)=>children}));
vi.mock('next/navigation',()=>({usePathname:()=>'/app'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'SYN-OWNER',role:'Owner'},profile:{id:'SYN',permissions:model.authorized?'ALL':[],properties:'ALL'},verification:'AUTHENTICATED'})}));
vi.mock('@/lib/use-front-desk-birthdays',()=>({useBirthdayCalendarDate:()=> '2026-10-29',useFrontDeskBirthdays:()=>({phase:model.phase,value:null,lastConfirmed:model.phase==='EXPIRED'?{ok:true,date:'2026-10-29',upcomingBirthdays:[model.guest]}:null,message:'Current counts unknown.',confirmedAt:'2026-10-29T05:40:00Z'})}));
vi.mock('@/lib/use-guest-moments',()=>({useGuestMoments:()=>({state:{'SYN-R:SYN-G':model.record},refresh:async()=>({'SYN-R:SYN-G':model.record}),sync:{status:'SYNCED'}})}));
import {GuestMomentsBridge} from '@/components/GuestMomentsBridge';
let tree:ReactTestRenderer|undefined;
beforeEach(()=>{model.phase='EXPIRED';model.authorized=true;model.record.personalizationRetention='ALLOWED';model.record.observations=[];model.record.status='OBSERVING';delete (model.record as typeof model.record&{completion?:unknown}).completion;});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());vi.useRealTimers();vi.unstubAllGlobals();});
it('keeps retention opt-out available for an existing record when birthday confirmation expires',async()=>{
 vi.useFakeTimers();vi.setSystemTime(Date.parse('2026-10-29T06:05:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 let node:any=null;const anchor:any={closest:()=>anchor,insertAdjacentElement:(_where:string,n:any)=>{n.nextElementSibling=anchor}};
 const doc={body:{},querySelector:(s:string)=>s==='[data-guest-moments-host]'?node:s.startsWith('.fd-')?anchor:null,querySelectorAll:()=>[],createElement:()=>node={dataset:{},remove:()=>{node=null}}};
 vi.stubGlobal('document',doc);vi.stubGlobal('window',{setInterval,clearInterval,confirm:()=>true});vi.stubGlobal('MutationObserver',class{observe(){}disconnect(){}});
 vi.stubGlobal('requestAnimationFrame',(cb:()=>void)=>setTimeout(cb,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);
 const fetch=vi.fn(async(url:string)=>Response.json(url.includes('guest-intelligence')?{ok:true,date:'2026-10-29',birthdayHorizonDays:7,upcomingBirthdays:[model.guest],guests:[model.guest]}:{ok:true,snapshot:{date:'2026-10-29',data:{}}}));vi.stubGlobal('fetch',fetch);
 await act(async()=>{tree=create(<GuestMomentsBridge/>)});await act(async()=>{await vi.advanceTimersByTimeAsync(10)});
 const optout=tree!.root.findAllByType('button').find(b=>b.children.join('')==='Do not retain personalization');expect(optout).toBeDefined();
 const disabled=optout!.parent!.type==='fieldset'&&optout!.parent!.props.disabled;
 await act(async()=>{await optout!.props.onClick()});
 const posts=fetch.mock.calls.filter((c:any[])=>c[1]?.method==='POST').length;
 console.info(JSON.stringify({scenario:'existing Guest Moment with expired birthday confirmation',optoutFieldsetDisabled:disabled,posts,visibleError:JSON.stringify(tree!.toJSON()).includes('Current birthday confirmation is required')}));
 expect(disabled).toBe(false);
});

async function mountPrivacy(response:'removed'|'dirty'|'refresh-failure'='removed'){
 vi.useFakeTimers();vi.setSystemTime(Date.parse('2026-10-29T06:05:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 let node:any=null;const anchor:any={closest:()=>anchor,insertAdjacentElement:(_where:string,n:any)=>{n.nextElementSibling=anchor}};
 vi.stubGlobal('document',{body:{},querySelector:(s:string)=>s==='[data-guest-moments-host]'?node:s.startsWith('.fd-')?anchor:null,querySelectorAll:()=>[],createElement:()=>node={dataset:{},remove:()=>{node=null}}});
 vi.stubGlobal('window',{setInterval,clearInterval,confirm:()=>true});vi.stubGlobal('MutationObserver',class{observe(){}disconnect(){}});vi.stubGlobal('requestAnimationFrame',(cb:()=>void)=>setTimeout(cb,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);
 const fetch=vi.fn(async(_url:string,init?:RequestInit)=>{
  if(init?.method==='POST'){
   const saved={...model.record,personalizationRetention:'DO_NOT_RETAIN',observations:response==='dirty'?[{note:'SYNTHETIC REMOVAL SENTINEL'}]:[],decision:undefined};
   if(response==='removed')model.record={...saved,status:'PREFERS_NO_ATTENTION',completion:{disposition:'PREFERS_NO_ATTENTION',completedAt:'2026-10-29T06:05:00Z',completedBy:'Synthetic Owner'}} as typeof model.record;
   return Response.json({ok:true,record:saved});
  }
  return Response.json({ok:true,snapshot:{date:'2026-10-29',data:{}}});
 });vi.stubGlobal('fetch',fetch);await act(async()=>{tree=create(<GuestMomentsBridge/>)});await act(async()=>{await vi.advanceTimersByTimeAsync(10)});return fetch;
}
const optout=()=>tree!.root.findAllByType('button').find(b=>b.children.join('')==='Do not retain personalization')!;
it.each(['EXPIRED','UNAVAILABLE'])('permits only privacy withdrawal for an existing canonical record with %s birthday evidence',async phase=>{
 model.phase=phase;const fetch=await mountPrivacy();expect(optout()).toBeDefined();expect(optout().props.disabled).toBe(false);
 const operational=tree!.root.findAllByType('fieldset');expect(operational.every(f=>f.props.disabled)).toBe(true);
 await act(async()=>{await optout().props.onClick()});await act(async()=>{await vi.advanceTimersByTimeAsync(10)});expect(fetch.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
 expect(JSON.stringify(tree!.toJSON())).toContain('retained observations and plan context were removed');
});
it('shows incomplete removal instead of success when HTTP 200 still contains personalization',async()=>{
 await mountPrivacy('dirty');await act(async()=>{await optout().props.onClick()});const html=JSON.stringify(tree!.toJSON());expect(html).toContain('could not be confirmed');expect(html).not.toContain('plan context were removed');
});
it('requires the independent refreshed canonical result before showing removal success',async()=>{
 await mountPrivacy('refresh-failure');await act(async()=>{await optout().props.onClick()});expect(JSON.stringify(tree!.toJSON())).toContain('could not be confirmed after refresh');expect(JSON.stringify(tree!.toJSON())).not.toContain('plan context were removed');
});
it('keeps privacy withdrawal available for completed canonical history during source unavailability',async()=>{
 model.phase='UNAVAILABLE';Object.assign(model.record,{status:'COMPLETED',completion:{disposition:'COMPLETED',completedAt:'2026-10-28T20:00:00Z',completedBy:'Synthetic Owner'}});
 await mountPrivacy();expect(optout()).toBeDefined();expect(optout().props.disabled).toBe(false);delete (model.record as typeof model.record&{completion?:unknown}).completion;
});
it('does not expose Guest Moments or opt-out without existing authorized access',async()=>{
 model.authorized=false;const fetch=await mountPrivacy();expect(tree!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();
});
