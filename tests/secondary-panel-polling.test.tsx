import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import AuditPage from '@/app/operations/audit/page';
import IntegrationsPage from '@/app/operations/integrations/page';
import FrontDeskReturningGuests from '@/components/FrontDeskReturningGuests';
import {useGuestMomentSource} from '@/lib/use-guest-moment-source';

vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-reception'},profile:{permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{auditTrail:[]}})}));
vi.mock('@/components/FrontDeskBirthdaySource',()=>({useFrontDeskBirthdaySource:()=>({value:null,lastConfirmed:null})}));

function GuestContext(){
  useGuestMomentSource('/app','2026-12-02',true);
  return null;
}

class Visibility extends EventTarget {
  visibilityState='visible';
  change(state:string){
    this.visibilityState=state;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

const paths=[
  '/api/audit/ledger?limit=300','/api/integrations/health',
  '/api/integrations/cloudbeds/guest-intelligence?view=returning-arrivals&date=2026-12-02','/api/operations/daily-brief?date=2026-12-02'
];
let view:ReactTestRenderer|undefined,visibility:Visibility;
const unavailable=()=>Response.json({ok:false,error:'Unavailable'},{status:503});
beforeEach(()=>{
  vi.useFakeTimers();vi.setSystemTime('2026-12-02T18:00:00Z');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  visibility=new Visibility();
  vi.stubGlobal('document',visibility);
  vi.stubGlobal('window',globalThis);
});
afterEach(async()=>{
  if(view)await act(async()=>view!.unmount());
  view=undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function openPanels(){
  await act(async()=>{view=create(<><AuditPage/><IntegrationsPage/><FrontDeskReturningGuests/><GuestContext/></>)});
}

it('skips all scheduled requests in hidden tabs and refreshes each source once on return',async()=>{
  const read=vi.fn(async(_url:string)=>unavailable());
  vi.stubGlobal('fetch',read);
  await openPanels();
  expect(read.mock.calls.map(([url])=>url).sort()).toEqual([...paths].sort());
  read.mockClear();
  visibility.change('hidden');
  await act(async()=>{await vi.advanceTimersByTimeAsync(120_000)});
  expect(read.mock.calls.map(([url])=>url)).toEqual([]);
  await act(async()=>visibility.change('visible'));
  expect(read.mock.calls.map(([url])=>url).sort()).toEqual([...paths].sort());
  read.mockClear();
  await act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});
  expect(read.mock.calls.map(([url])=>url).sort()).toEqual([...paths,paths[0]].sort());
});

it('delays hidden mount, coalesces slow requests and releases pending reads on unmount',async()=>{
  const read=vi.fn((_url:string,_init?:RequestInit)=>new Promise<Response>(()=>{}));
  vi.stubGlobal('fetch',read);
  visibility.change('hidden');
  await openPanels();
  expect(read.mock.calls.map(([url])=>url)).toEqual([]);
  await act(async()=>visibility.change('visible'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});
  expect(read.mock.calls.map(([url])=>url).sort()).toEqual([...paths].sort());
  await act(async()=>view!.unmount());
  view=undefined;
  expect(read.mock.calls.every(([,init])=>init?.signal?.aborted)).toBe(true);
  await act(async()=>{visibility.change('visible');await vi.advanceTimersByTimeAsync(60_000)});
  expect(read).toHaveBeenCalledTimes(paths.length);
});
