import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useSharedState} from '@/lib/use-shared-state';
import {applyToolsDelta} from '@/domain/tools-write';
import {establishClientSecurity} from '@/lib/client-security-context';
type Value={eventPlans:{id:string;notes:string}[];messageTemplates:{id:string;body:string}[]};
let current:ReturnType<typeof useSharedState<Value>>,renderer:ReactTestRenderer|undefined,state:Value,revision:number,fetchMock:ReturnType<typeof vi.fn>;
const seed:Value={eventPlans:[],messageTemplates:[]};
const envelope=()=>({scope:'tools',state,revision,updatedAt:'2026-11-04T18:00:00Z',updatedBy:'Synthetic Owner'});
function Probe(){current=useSharedState('tools',seed,'isolated-tools-delta',{normalize:value=>value as Value});return null;}
const mount=async()=>{await act(async()=>{renderer=create(<Probe/>);});};
const tick=async(ms:number)=>{await act(async()=>{await vi.advanceTimersByTimeAsync(ms);});};
async function transport(url:string,init?:RequestInit){if(init?.method==='PUT'){const body=JSON.parse(String(init.body));if(body.expectedRevision!==revision)return Response.json({error:'Conflict'},{status:409});state=applyToolsDelta(state,body.toolsDelta) as unknown as Value;revision++;}return Response.json(url.includes('metadata=1')?{...envelope(),state:undefined}:envelope());}
beforeEach(()=>{
 vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const storage=new Map<string,string>(),win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
 establishClientSecurity({id:'fixture-owner',role:'Owner'},{id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'});
 state={eventPlans:[{id:'one',notes:'original'}],messageTemplates:[{id:'history',body:'retained'}]};revision=1;fetchMock=vi.fn(transport);vi.stubGlobal('fetch',fetchMock);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
describe('ordinary Tools autosave uses the same bounded path',()=>{
 it('saves a changed row against the accepted revision without sending >4.5MB of history',async()=>{state.messageTemplates[0].body='x'.repeat(4_777_402);await mount();await act(async()=>current.setState(s=>({...s,eventPlans:[{...s.eventPlans[0],notes:'saved'}]})));await tick(300);expect(current.sync.status).toBe('SYNCED');expect(state.eventPlans[0].notes).toBe('saved');const writes=fetchMock.mock.calls.filter(([,init])=>init?.method==='PUT');expect(writes).toHaveLength(1);expect(Buffer.byteLength(String(writes[0][1]!.body))).toBeLessThan(300);});
 it.each(['network','truncated','503'])('never replays an uncertain %s autosave',async kind=>{await mount();fetchMock.mockImplementationOnce(async()=>{if(kind==='network')throw Error('offline');if(kind==='truncated')return new Response('{');return Response.json({error:'Unavailable'},{status:503});});await act(async()=>current.setState(s=>({...s,eventPlans:[{...s.eventPlans[0],notes:'unsure'}]})));await tick(300);expect(current.sync.message).toContain('unconfirmed');expect(current.state.eventPlans[0].notes).toBe('original');await tick(30000);expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(1);});
 it('rejects oversized individual changes before sending any request and does not retry',async()=>{await mount();await act(async()=>{await current.commit(s=>({...s,eventPlans:[{...s.eventPlans[0],notes:'x'.repeat(4_000_001)}]})).catch(()=>{});});expect(current.sync.message).toContain('Nothing was sent');await tick(30000);expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(0);expect(current.state.eventPlans[0].notes).toBe('original');});
});
