import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
import type {AccessProfile} from '@/config/access/permissions';
import type {ScreeningFeed,ScreenAlert} from '@/domain/guest-screening';
import GuestScreeningAlert from '@/components/GuestScreeningAlert';
import {GuestScreeningScope,GuestScreeningCaseLink,GuestScreeningLink} from '@/components/GuestScreeningSlots';

vi.mock('next/navigation',()=>({usePathname:()=>path}));
vi.mock('next/dynamic',()=>({default:()=>GuestScreeningAlert}));
let path:string,view:ReactTestRenderer|undefined,feed:ScreeningFeed,response:number,ack:boolean;
let writes:Record<string,unknown>[];
const show=vi.fn(),priority=vi.fn();
const board='/operations/guest-care/verification';
const stamp=()=>new Date().toISOString();
const profile:AccessProfile={id:'synthetic',mode:'ROLE',label:'Synthetic profile',permissions:'ALL',properties:'ALL'};
const hold=(overrides:Partial<ScreenAlert>={}):ScreenAlert=>({
 id:'opaque/one',tone:'red',stage:'TODAY',version:7,raisedAt:stamp(),confirmed:false,...overrides
});
const text=()=>JSON.stringify(view!.toJSON());
const button=(name:string)=>view!.root.findAllByType('button').find(b=>b.children.includes(name))!;
const links=()=>view!.root.findAllByType('a').map(a=>a.props.href);
const event=(name='guest-screening-change')=>act(async()=>{window.dispatchEvent(new Event(name));});
const advance=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
async function render(role='Operations Manager',access=profile){
 const user={role,id:'synthetic'};
 establishClientSecurity(user,access);
 await act(async()=>{view=create(<GuestScreeningScope user={user} profile={access} enabled signOut={()=>{}}>
  <GuestScreeningLink place="today"/><GuestScreeningLink place="desk"/><GuestScreeningLink place="handover"/>
  <GuestScreeningCaseLink caseId="case/one"/>
 </GuestScreeningScope>,{createNodeMock:el=>el.type==='dialog'?{showModal:show,open:true,close:vi.fn()}:null});});
}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-29T10:00:00Z'));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:false,querySelector:priority}));
 vi.stubGlobal('window',new EventTarget());vi.stubGlobal('navigator',{onLine:true});
 show.mockClear();priority.mockReset();
 path='/app';response=200;ack=true;writes=[];
 feed={ok:true,alerts:[hold()],active:1,pending:0,canManage:true,canVerify:true,fresh:true,complete:true,asOf:stamp(),now:stamp()};
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
  if(init.method==='POST'){
   const body=JSON.parse(String(init.body));writes.push(body);
   if(!ack)return Response.json({ok:false,error:'Private reason'},{status:409});
   feed.alerts=feed.alerts.map(a=>a.id===body.id?{...a,ack:{by:'Private Name',at:stamp()}}:a);
   return Response.json({ok:true});
  }
  expect(url).toBe('/api/guest-screening?feed=1');expect(init.cache).toBe('no-store');
  return Response.json({...feed,now:stamp(),name:'Private Name',incident:'Private facts'},{status:response});
 }));
});
afterEach(async()=>{
 if(view)await act(async()=>view!.unmount());
 view=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();
});

describe('Guest verification on shared staff screens',()=>{
 it.each(['Time Clock','Bar','Maintenance'])('does not request or publish the feed for %s',async role=>{
  await render(role);expect(fetch).not.toHaveBeenCalled();expect(text()).toBe('null');
 });
 it('respects property scope even for an owner',async()=>{
  await render('Owner',{...profile,properties:[]});expect(fetch).not.toHaveBeenCalled();
 });
 it.each(['Reception','Front Desk Lead','Night Staff'])('protects management controls from %s, links all live views to the same hold',async role=>{
  await render(role);
  expect(show).toHaveBeenCalledOnce();expect(text()).toContain('Pause check-in');
  expect(text()).toContain('1 check-in on hold');expect(text()).toContain('Live guest verification');
  expect(links().filter(h=>h===board+'?alert=opaque%2Fone')).toHaveLength(3);
  expect(links()).toContain(board);expect(links()).toContain(board+'?case=case%2Fone');
  expect(text()).not.toContain('Take charge');expect(text()).not.toContain('Private');
 });
 it('never labels a confirmed identity as a refusal',async()=>{
  feed.alerts=[hold({confirmed:true,ack:{by:'Private Name',at:stamp()}})];
  await render();expect(text()).toContain('Manager in charge');expect(text()).not.toContain('Restriction confirmed');
 });
 it('supports multiple alerts and retries ambiguous writes with one operation ID, without releasing a hold',async()=>{
  feed.alerts.push(hold({id:'two',stage:'IN_HOUSE'}));ack=false;
  await render();expect(links()).toContain(board+'?alert=two');
  await act(async()=>button('Take charge').props.onClick());
  expect(text()).toContain('Response unconfirmed');expect(text()).not.toContain('Private');
  ack=true;await act(async()=>button('Take charge').props.onClick());
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[1]).toEqual({action:'ack',id:'opaque/one',version:7,operationId:expect.any(String)});
  expect(text()).toContain('Contact');expect(links()).toContain(board+'?alert=two');
  await act(async()=>button('Take charge').props.onClick());
  expect(text()).not.toContain('alertdialog');expect(text()).toContain('Manager in charge');
  expect(text()).toContain('2 urgent reviews');expect(text()).not.toContain('Private');
 });
 it('defers to active safety or idle dialogs, reminds locally after 45s and escalates after 60s',async()=>{
  priority.mockReturnValue(true);await render();expect(show).not.toHaveBeenCalled();
  priority.mockReturnValue(false);await advance(500);expect(show).toHaveBeenCalledOnce();
  await act(async()=>button('Return to work').props.onClick());
  await advance(44_999);expect(text()).not.toContain('alertdialog');
  await advance(1);expect(text()).toContain('alertdialog');
  await act(async()=>button('Return to work').props.onClick());
  await advance(14_500);expect(text()).toContain('alertdialog');
  expect(text()).toContain('Call the backup manager now');expect(writes).toEqual([]);
 });
 it('rearms for an arrival or new hold and never obstructs private verification',async()=>{
  feed.alerts=[hold({stage:'UPCOMING'})];await render();
  await act(async()=>button('Return to work').props.onClick());expect(text()).not.toContain('alertdialog');
  feed.alerts=[hold()];await event();expect(text()).toContain('alertdialog');
  path=board;await event();expect(text()).not.toContain('alertdialog');expect(text()).not.toContain('aside');
 });
 it('retains the last hold offline, permits an acknowledgment with a stale upstream feed, and drops revoked access',async()=>{
  await render();await event('offline');expect(text()).toContain('Updates unavailable');
  expect(button('Take charge').props.disabled).toBe(true);
  await act(async()=>button('Take charge').props.onClick());expect(writes).toEqual([]);
  feed.fresh=false;await event('online');expect(text()).toContain('Screening updates unavailable');
  expect(button('Take charge').props.disabled).toBe(false);
  response=403;await event();expect(text()).toBe('null');
 });
 it('shows partial coverage alongside amber counts, distinguishes outages, and stays quiet on clear',async()=>{
  feed.complete=false;feed.alerts=[hold({tone:'amber'})];await render();
  expect(text()).toContain('Partial coverage');expect(text()).toContain('1 ID check pending');
  expect(text()).not.toContain('unavailable');expect(text()).not.toContain('alertdialog');
  feed.fresh=false;await event();expect(text()).toContain('Screening unavailable');
  feed.fresh=true;feed.complete=true;feed.alerts=[];await event();
  expect(text()).toContain('Guest verification · Walk-ins');expect(text()).not.toContain('Live guest verification');
  expect(text()).not.toContain('alertdialog');expect(links()).toEqual([board,board+'?case=case%2Fone']);
 });
});
