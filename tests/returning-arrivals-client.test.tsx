import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {arrivalInput,arrivalView,arrivalAt,arrivalDay} from './helpers/returning-arrivals-fixture';
import {captureReturningArrivalsBaseline,projectReturningArrivals} from '@/domain/returning-arrivals';
const access=vi.hoisted(()=>({user:{id:'reception-A'},profile:{permissions:'ALL' as const,properties:'ALL' as const},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
import FrontDeskReturningGuests from '@/components/FrontDeskReturningGuests';
let tree:ReactTestRenderer|undefined;
const g=(n:string,returning:boolean|null=true)=>({guestID:'G'+n,reservationID:'R'+n,guestName:'Example '+n,returning,stayCount:returning?3:returning===false?1:null,lastStayDate:'2026-10-10'});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(arrivalAt);vi.stubGlobal('window',globalThis);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);access.user.id='reception-A';access.verification='AUTHENTICATED';});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
const text=()=>JSON.stringify(tree!.toJSON());
const mount=async()=>act(async()=>{tree=create(<FrontDeskReturningGuests embedded/>)});
it('populates all preexisting arrivals without waiting for a future brief or clipping at eight',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(arrivalView(Array.from({length:12},(_,i)=>g(String(i)))))));await mount();
 expect(tree!.root.findAllByType('article')).toHaveLength(12);expect(text()).toContain('Example 11');expect(text()).toContain('no added-since-brief timing is inferred');expect(text()).not.toContain('Added since brief</');
});
it('uses one existing poll, distinguishes a late booking from recovered history, and reopens reproducibly',async()=>{
 const original=arrivalInput([g('1',null),g('2')]),baseline=captureReturningArrivalsBaseline(original);
 const updated=arrivalInput([g('1'),g('2'),g('3')]);updated.baseline=baseline;updated.publishedAt=arrivalAt;
 let body=projectReturningArrivals(original);const read=vi.fn(async(_input:RequestInfo|URL)=>Response.json(body));vi.stubGlobal('fetch',read);await mount();
 expect(text()).not.toContain('Welcome back · Example 1');body=projectReturningArrivals(updated);
 await act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});expect(read).toHaveBeenCalledTimes(2);
 expect(text()).toContain('History now confirmed');expect(text()).toContain('Added since brief');expect(text()).toContain('Example 3');
 const saved=text();await act(async()=>tree!.unmount());tree=undefined;await mount();expect(text()).toBe(saved);
 expect(read.mock.calls.every(c=>String(c[0]).includes('view=returning-arrivals'))).toBe(true);
});
it('removes canceled/date-changed reservations and moves check-ins into a separate in-house disclosure',async()=>{
 let body=arrivalView([g('1'),g('2'),g('3')]);vi.stubGlobal('fetch',vi.fn(async()=>Response.json(body)));await mount();
 const i=arrivalInput([{...g('1'),status:'checked_in'}]);i.today.inHouse=i.today.arrivals;i.today.counts.inHouseReservations=1;
 body=projectReturningArrivals(i);await act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});
 expect(text()).not.toContain('Example 2');expect(text()).not.toContain('Example 3');const house=tree!.root.findAllByType('details').find(d=>d.findByType('summary').children.join('').startsWith('Already in house'))!;
 expect(house.findAllByType('article')).toHaveLength(1);expect(house.props.open).not.toBe(true);expect(tree!.root.findAllByType('article')).toHaveLength(1);
});
it('drops an old-account response and never displays its guests in the next account',async()=>{
 let resolve!:(r:Response)=>void;const held=new Promise<Response>(r=>resolve=r);vi.stubGlobal('fetch',vi.fn().mockReturnValueOnce(held).mockResolvedValue(Response.json(arrivalView([g('B')]))));await mount();
 access.user.id='recipient-B';await act(async()=>tree!.update(<FrontDeskReturningGuests embedded/>));
 await act(async()=>resolve(Response.json(arrivalView([g('PRIVATE-A')]))));expect(text()).toContain('Example B');expect(text()).not.toContain('PRIVATE-A');
});
it('clears immediately when current authorization is unavailable and ignores a held result',async()=>{
 let resolve!:(r:Response)=>void;vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(r=>resolve=r)));await mount();access.verification='VERIFICATION_UNAVAILABLE';await act(async()=>tree!.update(<FrontDeskReturningGuests/>));
 await act(async()=>resolve(Response.json(arrivalView([g('PRIVATE')]))));expect(text()).not.toContain('PRIVATE');expect(text()).toContain('restricted');
});
it.each(['wrong date','wrong property','legacy body','denied'])('does not convert %s into a zero or retain old guests',async boundary=>{
 const value:any=arrivalView([g('PRIVATE')]);if(boundary==='wrong date')value.date='2026-12-02';if(boundary==='wrong property')value.propertyId='other';if(boundary==='legacy body')delete value.version;
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(boundary==='denied'?{ok:false,error:'Permission denied'}:value,{status:boundary==='denied'?403:200})));await mount();expect(text()).not.toContain('PRIVATE');expect(text()).not.toContain('0 CONFIRMED');expect(text()).toContain('Unavailable');
});
it('changes the dated request at Mexico City midnight without accepting yesterday’s late response',async()=>{
 vi.setSystemTime('2026-12-04T05:59:59Z');let resolve!:(r:Response)=>void;const read=vi.fn().mockImplementationOnce(()=>new Promise<Response>(r=>resolve=r)).mockResolvedValue(Response.json(arrivalView([], '2026-12-04','2026-12-04T06:00:00Z')));vi.stubGlobal('fetch',read);await mount();
 await act(async()=>{await vi.advanceTimersByTimeAsync(1001)});await act(async()=>resolve(Response.json(arrivalView([g('OLD')]))));expect(text()).not.toContain('Example OLD');expect(read.mock.calls[0][0]).toContain(arrivalDay);expect(read.mock.calls[1][0]).toContain('2026-12-04');
});
