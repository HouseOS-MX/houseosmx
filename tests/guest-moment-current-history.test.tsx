import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {GuestMomentState} from '@/domain/guest-moments';
const model=vi.hoisted(()=>({authorized:true,property:true,path:'/app',date:'2026-11-04',phase:'CURRENT',data:null as any,current:null as any,state:{} as GuestMomentState}));
vi.mock('react-dom',()=>({createPortal:(children:unknown)=>children}));
vi.mock('next/navigation',()=>({usePathname:()=>model.path}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'SYNTHETIC-OWNER',role:'Owner'},profile:{id:'SYNTHETIC',permissions:model.authorized?'ALL':[],properties:model.property?'ALL':['OTHER-PROPERTY']},verification:'AUTHENTICATED'})}));
vi.mock('@/lib/use-front-desk-birthdays',()=>({useBirthdayCalendarDate:()=>model.date}));
vi.mock('@/lib/use-guest-moment-source',()=>({useGuestMomentSource:()=>({data:model.data,current:model.current,phase:model.phase,message:model.phase==='CURRENT'?'Confirmed birthday evidence':'Last confirmed; current source unavailable',confirmedAt:'2026-11-04T18:00:00Z'})}));
const refresh=vi.fn(async()=>model.state);
vi.mock('@/lib/use-guest-moments',()=>({useGuestMoments:()=>({state:model.state,refresh,sync:{status:'SYNCED'}})}));
import {GuestMomentsBridge} from '@/components/GuestMomentsBridge';
const guest=(id='CURRENT',birthdayDate='2026-11-04',birthdayInDays=0)=>({reservationID:'SYN-R-'+id,guestID:'SYN-G-'+id,guestName:'Synthetic '+id,birthdayDate,birthdayInDays,checkIn:'2026-11-01',checkOut:'2026-11-08',status:'checked_in'});
function record(id:string,day:string,completion=false){const g=guest(id,day);return {...g,key:g.reservationID+':'+g.guestID,kind:'BIRTHDAY',operatingDate:'2026-11-01',createdAt:'2026-11-01T18:00:00Z',status:completion?'COMPLETED':'OBSERVING',personalizationRetention:'ALLOWED',observations:[{id:'SYN-O-'+id,sourceFunction:'Front Desk',actor:'Synthetic Reception',createdAt:'2026-11-01T18:00:00Z',actualContext:'UNCLEAR',socialContext:'UNCLEAR',note:'Synthetic saved context '+id}],...(completion?{completion:{disposition:'COMPLETED',completedAt:'2026-11-01T18:00:00Z',completedBy:'Synthetic Reception'}}:{})} as GuestMomentState[string]}
let tree:ReactTestRenderer|undefined;
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(Date.parse('2026-11-04T18:01:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 model.authorized=true;model.property=true;model.path='/app';model.date='2026-11-04';model.phase='CURRENT';model.data={date:model.date,birthdayHorizonDays:7,dobSync:{status:'COMPLETE',lastConfirmedAt:'2026-11-04T18:00:00Z'},upcomingBirthdays:[guest()]};model.current=model.data;
 model.state=Object.fromEntries([record('CURRENT',model.date),record('OLD','2026-10-29'),record('DONE','2026-10-28',true)].map(r=>[r.key,r]));
 let node:any=null;const heading={textContent:'upcoming birthdays',closest:()=>anchor};const anchor:any={closest:()=>anchor,insertAdjacentElement:(_p:string,n:any)=>{n.nextElementSibling=anchor},querySelector:()=>anchor};
 vi.stubGlobal('document',{body:{},querySelector:(s:string)=>s==='[data-guest-moments-host]'?node:s==='.bar-page'?model.path==='/operations/bar'?anchor:null:s.startsWith('.fd-')?anchor:null,querySelectorAll:()=>[heading],createElement:()=>node={dataset:{},remove:()=>{node=null}}});
 vi.stubGlobal('window',{confirm:()=>true});vi.stubGlobal('MutationObserver',class{observe(){}disconnect(){}});vi.stubGlobal('requestAnimationFrame',(cb:()=>void)=>setTimeout(cb,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true})));refresh.mockClear();
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals()});
async function mount(){await act(async()=>{tree=create(<GuestMomentsBridge/>)});await act(async()=>{await vi.advanceTimersByTimeAsync(10)})}
const text=(v:unknown)=>JSON.stringify(v);
it('excludes an unfinished old saved record from ACTIVE but keeps it and its context accessible in history',async()=>{
 await mount();const html=text(tree!.toJSON());expect(html).toContain('1 listed');
 const active=tree!.root.findByProps({'data-guest-moments-current':true}),history=tree!.root.findByProps({'data-guest-moments-history':true});
 expect(active.findAllByType('b').map(b=>b.children.join('')).join(' ')).not.toContain('Synthetic OLD');expect(history.findAllByType('b').map(b=>b.children.join('')).join(' ')).toContain('Synthetic OLD');
 expect(html).toContain('Retained / history');expect(html).toContain('Synthetic saved context OLD');
 const before=JSON.stringify(model.state);const summary=history.findAllByType('summary').find(s=>typeof s.props.onClick==='function')!;await act(async()=>summary.props.onClick({preventDefault(){}}));expect(history.props.open).toBe(true);
 expect(JSON.stringify(model.state)).toBe(before);expect(fetch).not.toHaveBeenCalled();
});
it.each(['LAST_CONFIRMED','EXPIRED'])('preserves %s positive display and history without enabling work',async phase=>{
 model.phase=phase;model.current=null;model.data.retained=true;model.data.dobSync.lastConfirmedAt='2026-11-04T17:00:00Z';await mount();expect(text(tree!.toJSON())).toContain('1 listed');expect(text(tree!.toJSON())).toContain(phase.toLowerCase().replaceAll('_',' '));
 expect(tree!.root.findAllByType('fieldset').every(f=>f.props.disabled)).toBe(true);
 expect(tree!.root.findAllByType('button').filter(b=>b.children.join('')==='Do not retain personalization').length).toBeGreaterThan(0);expect(fetch).not.toHaveBeenCalled();
});
it('uses UNKNOWN when source delivery fails, while preserving all saved history and privacy controls',async()=>{
 model.data=null;model.current=null;model.phase='UNAVAILABLE';await mount();expect(text(tree!.toJSON())).toContain('Unknown');
 expect(tree!.root.findByProps({'data-guest-moments-current':true}).findAllByType('article')).toHaveLength(0);
 expect(tree!.root.findByProps({'data-guest-moments-history':true}).findAllByType('article')).toHaveLength(3);
 expect(tree!.root.findAllByType('button').filter(b=>b.children.join('')==='Do not retain personalization').every(b=>!b.props.disabled)).toBe(true);expect(fetch).not.toHaveBeenCalled();
});
it('moves a record to retained history on a newer authoritative membership exclusion without writing a disposition',async()=>{
 await mount();const before=JSON.stringify(model.state);model.data={...model.data,upcomingBirthdays:[]};model.current=model.data;
 await act(async()=>tree!.update(<GuestMomentsBridge/>));expect(text(tree!.toJSON())).toContain('0 listed');
 expect(tree!.root.findByProps({'data-guest-moments-history':true}).findAllByType('article')).toHaveLength(3);expect(JSON.stringify(model.state)).toBe(before);expect(fetch).not.toHaveBeenCalled();
});
it('keeps withdrawn personalization out of retained context',async()=>{
 const r=Object.values(model.state).find(r=>r.guestName==='Synthetic OLD')!;r.personalizationRetention='DO_NOT_RETAIN';await mount();
 expect(text(tree!.toJSON())).not.toContain('Synthetic saved context OLD');expect(text(tree!.toJSON())).toContain('Personalization retention disabled');expect(fetch).not.toHaveBeenCalled();
});
it('keeps historical saved records accessible in Bar without adding them to its narrower active list',async()=>{
 model.path='/operations/bar';await mount();expect(text(tree!.toJSON())).toContain('1 ACTIVE');expect(tree!.root.findByProps({'data-guest-moments-history':true}).findAllByType('article')).toHaveLength(2);
 expect(tree!.root.findAllByType('button').some(b=>b.children.join('')==='Do not retain personalization')).toBe(false);
});
it.each(['permission','property'])('does not render saved history across denied %s access',async boundary=>{
 model.authorized=boundary!=='permission';model.property=boundary!=='property';await mount();expect(tree!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();
});

it('saves an arrival draft and reopens its plan after the guest checks in',async()=>{
 const g={...guest('ARRIVAL','2026-11-05',1),checkIn:model.date,status:'confirmed'};
 model.state={};model.data={...model.data,upcomingBirthdays:[g]};model.current=model.data;
 await mount();
 const button=(label:string)=>tree!.root.findAllByType('button').find(b=>b.children.join('')===label)!;
 expect(tree!.root.findAllByType('fieldset')[0].props.disabled).toBe(false);
 expect(button('Add observation').props.disabled).toBe(true);
 await act(async()=>button('Prepare plan').props.onClick());
 vi.stubGlobal('FormData',class{get(){return 'Set aside a birthday card'}});
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{
  const body=JSON.parse(String(init.body));
  expect(body).toMatchObject({action:'SAVE_PRE_ARRIVAL_PLAN',baseVersion:'',birthdayDate:g.birthdayDate});
  const saved={...record('ARRIVAL',g.birthdayDate),preArrivalPlan:{text:body.plan,version:body.requestId,author:'Front Desk'}};
  model.state={[saved.key]:saved};return Response.json({ok:true,record:saved});
 }));
 await act(async()=>{await tree!.root.findByType('form').props.onSubmit({preventDefault(){},currentTarget:{}})});
 expect(tree!.root.findAllByProps({role:'dialog'})).toHaveLength(0);
 g.status='checked_in';model.data={...model.data,upcomingBirthdays:[{...g}]};model.current=model.data;
 await act(async()=>tree!.update(<GuestMomentsBridge/>));
 await act(async()=>button('Prepare plan').props.onClick());
 expect(tree!.root.findAllByType('textarea').find(t=>t.props.name==='plan')!.props.defaultValue).toBe('Set aside a birthday card');
 expect(fetch).toHaveBeenCalledTimes(1);
});
it('opens exactly one plan editor for a fresh four-day-ahead birthday before a saved Moment exists, then saves and finds it after reopening',async()=>{
 const g=guest('ADVANCE','2026-11-08',4);model.data={...model.data,upcomingBirthdays:[g]};model.current=model.data;model.state={};
 await mount();expect(tree!.root.findAllByType('fieldset').every(f=>!f.props.disabled)).toBe(true);expect(tree!.root.findAllByType('button').find(b=>b.children.join('')==='Add observation')!.props.disabled).toBe(true);expect(tree!.root.findAllByType('button').find(b=>b.children.join('')==='Record missed')!.props.disabled).toBe(true);
 const button=()=>tree!.root.findAllByType('button').find(b=>b.children.join('')==='Prepare plan'||b.children.join('')==='Review plan')!;
 await act(async()=>button().props.onClick());expect(tree!.root.findAllByProps({role:'dialog'})).toHaveLength(1);expect(fetch).not.toHaveBeenCalled();
 const fields=new Map([['fact','Synthetic guest preference'],['recommendation','Quiet celebration'],['plan','Meet at reception'],['owner','Front Desk'],['readyBy','2026-11-08T18:00:00-06:00'],['estimatedSpendMxn','0']]);
 vi.stubGlobal('FormData',class{get(key:string){return fields.get(key)??null}});
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{const body=JSON.parse(String(init.body));expect(body).toMatchObject({action:'DECIDE',key:g.reservationID+':'+g.guestID,plan:'Meet at reception'});const r={...record('ADVANCE',g.birthdayDate),decision:{requestId:body.requestId,fact:fields.get('fact')!,recommendation:fields.get('recommendation')!,plan:fields.get('plan')!,owner:fields.get('owner')!,readyBy:fields.get('readyBy')!,estimatedSpendMxn:0,decidedAt:'2026-11-04T18:01:00Z',decidedBy:'Synthetic Reception',work:[],generatedTaskIds:[]},status:'AUTHORIZED' as const};model.state={[r.key]:r};return Response.json({ok:true,record:r})}));
 await act(async()=>{await tree!.root.findByType('form').props.onSubmit({preventDefault(){},currentTarget:{}})});
 expect(tree!.root.findAllByProps({role:'dialog'})).toHaveLength(0);expect(text(tree!.toJSON())).toContain('Plan saved within staff discretion');
 await act(async()=>tree!.update(<GuestMomentsBridge/>));expect(text(tree!.toJSON())).toContain('Meet at reception');
 await act(async()=>button().props.onClick());expect(tree!.root.findAllByType('textarea').find(t=>t.props.name==='plan')!.props.defaultValue).toBe('Meet at reception');
 expect(fetch).toHaveBeenCalledTimes(1);
});
it('keeps an open editor and unsaved fields mounted when confirmation expires; save fails visibly without a POST',async()=>{
 await mount();await act(async()=>tree!.root.findAllByType('button').find(b=>b.children.join('')==='Prepare plan')!.props.onClick());
 const form=tree!.root.findByType('form');model.current=null;model.phase='EXPIRED';model.data.dobSync.lastConfirmedAt='2026-11-04T17:00:00Z';await act(async()=>tree!.update(<GuestMomentsBridge/>));expect(tree!.root.findByType('form')).toBe(form);
 vi.stubGlobal('FormData',class{get(){return ''}});await act(async()=>{await form.props.onSubmit({preventDefault(){},currentTarget:{}})});expect(tree!.root.findAllByProps({role:'alert'})).toHaveLength(1);expect(fetch).not.toHaveBeenCalled();expect(tree!.root.findAllByProps({role:'dialog'})).toHaveLength(1);
});
it.each([0,1])('opens a plan for the exact current day %i identity despite retained delivery and stale booked evidence, without needing a saved record',async days=>{
 const g=guest('CURRENT-'+days,days?'2026-11-05':'2026-11-04',days);model.state={};model.data={...model.data,retained:true,birthdays:days?[]:[g],upcomingBirthdays:[g],dobSync:{status:'PARTIAL',lastConfirmedAt:'2026-11-04T18:00:00Z',todayCheck:{date:model.date,lastAttemptAt:'2026-11-04T18:00:00Z',confirmedAt:'2026-11-04T18:00:00Z',status:'COMPLETE',scope:'VERIFIED_CURRENT_GUESTS',partialCoverage:true}},bookedBirthdays:[{...g,date:model.date,stayStatus:'In house',confirmedAt:'2026-11-04T17:00:00Z',reservationConfirmedAt:'2026-11-04T17:00:00Z',retained:true}]};model.current=model.data;
 await mount();expect(tree!.root.findAllByType('fieldset').every(f=>!f.props.disabled)).toBe(true);await act(async()=>tree!.root.findAllByType('button').find(b=>b.children.join('')==='Prepare plan')!.props.onClick());expect(tree!.root.findAllByProps({role:'dialog'})).toHaveLength(1);expect(fetch).not.toHaveBeenCalled();
});
