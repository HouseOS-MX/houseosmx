import React,{createElement,isValidElement,type ReactNode} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({overview:vi.fn(),id:'synthetic-reader',corrected:false}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:mocks.id}})}));
vi.mock('@/server/three-s-read',()=>({getThreeSOverview:mocks.overview}));
vi.mock('next/link',()=>({default:({children,...props}:any)=>createElement('a',props,children)}));
import ManualSignals from '@/app/operations/signals/ManualSignals';
import SignalsPage from '@/app/operations/signals/page';
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const titles=['Reported poor reception service','Reported poor value and inconsistent activity pricing'];
const actor={actorName:'Synthetic Owner',actorRole:'Owner',actorUserId:'synthetic-author',actorUserCode:'00',capability:'OWNER'};
const detail=(index:number)=>({
 signal:{id:ids[index],title:titles[index],status:'WATCHING',severity:'ATTENTION',domain:'GUEST_EXPERIENCE',signal_type:'ANOMALY',polarity:'RISK',standard_id:'synthetic-standard-'+index,metrics_json:{manual:{revision:1,sourceId:'synthetic-source-'+index,createdAt:'2026-10-01T12:00:00Z',createdBy:actor,responsibleFunction:index?'Operations / Activities':'Front Desk / Operations',nextAction:'Investigate the synthetic report without presuming misconduct.',followUpDate:null}}},
 standard:{title:index?'Activity Value & Pricing Transparency':'Human welcome',standard_key:'synthetic-standard-'+index},
 source:{id:'synthetic-source-'+index,occurred_at:'2026-10-01T12:00:00Z',payload_json:{actor,source:{platform:'Isolated test fixture',text:'Synthetic retained source '+index,score:null,stayMonth:null,publicationDate:null,url:null}},...(mocks.corrected&&index===1?{effectiveMetadata:{stayMonth:'2026-10',correction:{id:'synthetic-correction',occurredAt:'2026-10-27T12:00:00Z',executor:'Synthetic authenticated administrator',authorizedBy:'HOUSE OS CONTROL',command:'A-GUEST-SIGNALS-02-CORRECT-RELEASE',reason:'Verified omission during initial manual registration.',evidenceReference:'Synthetic retained review evidence'}}}:{})},
 evidenceExcerpt:'Synthetic retained source '+index,history:[{id:'synthetic-audit-'+index,occurred_at:'2026-10-01T12:00:00Z',payload_json:{actor,toStatus:'WATCHING',note:'Synthetic audit '+index}}],historyPage:0,historyHasMore:false,
});
let view:ReactTestRenderer|undefined;
const read=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(read).join('');
beforeEach(()=>{
 mocks.id='synthetic-reader';mocks.corrected=false;vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 mocks.overview.mockResolvedValue({signals:[],standards:[],signalRequirements:[]});
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
  const id=new URL(url,'http://local.invalid').searchParams.get('id'),index=ids.indexOf(id||'');
  return Response.json({ok:true,actorUserId:mocks.id,authority:{read:true,create:false,manage:false},...(id?{detail:detail(index)}:{workspace:{signals:ids.map((_,i)=>detail(i).signal),standards:[],sources:[],page:0,hasMore:false}})});
 }));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined;}vi.unstubAllGlobals();vi.restoreAllMocks();});
function manualProps(node:ReactNode):any[]{
 if(Array.isArray(node))return node.flatMap(manualProps);
 if(!isValidElement<{children?:ReactNode}>(node))return[];
 return [...(node.type===ManualSignals?[node.props]:[]),...manualProps(node.props.children)];
}
describe('individual existing Signal detail navigation',()=>{
 it.each(['synthetic-owner','synthetic-independent-manager'])('shows the audited effective month and inspectable original evidence after refresh for %s',async identity=>{
  mocks.id=identity;mocks.corrected=true;
  for(let refresh=0;refresh<2;refresh++){
   await act(async()=>{view=create(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:ids[1]}));});
   const text=read(view!.toJSON());expect(text).toContain('Guest stay: October 2026 — metadata corrected');expect(text).toContain('Metadata correction provenance');expect(text).toContain('Original recorded month: Unknown');expect(text).toContain('synthetic-correction');expect(text).toContain('guest stay Unknown');expect(text).toContain('Synthetic retained source 1');
   await act(async()=>view!.unmount());view=undefined;
  }
 });
 it.each([0,1])('passes query identity %s through the real Signals page in success and source-unavailable states',async index=>{
  const query=Promise.resolve({signal:ids[index]});
  expect(manualProps(await SignalsPage({searchParams:query}))).toEqual([{initialSignalId:ids[index]}]);
  mocks.overview.mockRejectedValueOnce(Error('Isolated unavailable overview'));
  expect(manualProps(await SignalsPage({searchParams:query}))).toEqual([{initialSignalId:ids[index]}]);
 });
 it.each([0,1])('opens source and history for the selected record %s and finds it again after remount',async index=>{
  for(let refresh=0;refresh<2;refresh++){
   await act(async()=>{view=create(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:ids[index]}));});
   const region=view!.root.findByProps({'aria-label':'Signal detail'}),body=read({children:region.children});
   expect(body).toContain(titles[index]);expect(body).toContain('Synthetic retained source '+index);expect(body).toContain('Synthetic audit '+index);
   expect(vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('?id='+ids[index]))).toBe(true);
   await act(async()=>view!.unmount());view=undefined;
  }
  for(const [,options] of vi.mocked(fetch).mock.calls)expect((options as RequestInit|undefined)?.method).not.toBe('POST');
 });
 it('changes the selected canonical detail on a second direct navigation',async()=>{
  await act(async()=>{view=create(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:ids[0]}));});
  await act(async()=>view!.update(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:ids[1]})));
  const region=view!.root.findByProps({'aria-label':'Signal detail'});
  expect(region.findAllByType('h3')[0].children.join('')).toBe(titles[1]);expect(region.findAllByType('p').map(p=>read({children:p.children})).join('')).toContain('synthetic-source-1');
 });
 it('shows authorization denial and never substitutes another record',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:false,error:'Authorized management access required.'},{status:403})));
  await act(async()=>{view=create(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:ids[1]}));});
  expect(read(view!.toJSON())).toContain('Authorized management access');expect(view!.root.findAllByProps({'aria-label':'Signal detail'})).toHaveLength(0);
 });
 it('shows missing/invalid detail as an error without fabricating a record',async()=>{
  const original=fetch;vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('?id=')?Response.json({ok:false,error:'Manual signal not found.'},{status:404}):original(url)));
  await act(async()=>{view=create(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:'not-a-record'}));});
  expect(read(view!.toJSON())).toContain('Manual signal not found.');expect(view!.root.findAllByProps({'aria-label':'Signal detail'})).toHaveLength(0);
 });
 it('preserves independent readback for another authorized identity',async()=>{
  mocks.id='synthetic-independent-manager';
  await act(async()=>{view=create(createElement<{initialSignalId?:string}>(ManualSignals,{initialSignalId:ids[1]}));});
  expect(view!.root.findByProps({'aria-label':'Signal detail'}).findAllByType('h3')[0].children.join('')).toBe(titles[1]);
 });
});
