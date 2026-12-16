import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
const access=vi.hoisted(()=>({user:{id:'isolated-actor'},profile:{permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{guestCases:[]},addAudit:vi.fn()})}));
let root:ReactTestRenderer;
const date='2026-10-23',early='2026-10-23T15:00:00Z',late='2026-10-23T16:00:00Z';
const country={countries:[{code:'MX',name:'Mexico',count:2}],uniqueCountries:1,representedGuests:2,totalGuests:3,unknownGuests:1,fromExplicitNationality:1,fromResidenceFallback:1};
const retained=(at=early)=>({ok:true,retained:true,date,guestCountriesRepresented:country,nationalityConfirmedAt:at,upcomingBirthdays:[],birthdayHorizonDays:7,dobSync:{lastConfirmedAt:at,status:'PARTIAL'},guests:[{guestName:'Must not appear from retained summary',balance:9999}]});
const full=(at=late)=>({ok:true,date,asOf:at,source:'CLOUDBEDS_PMS',guests:[],birthdays:[],upcomingBirthdays:[],birthdayHorizonDays:7,returningGuests:0,returningGuestsStatus:'LIVE',arrivalOutstanding:125,currency:'MXN',guestCountriesRepresented:country,nationalityConfirmedAt:at,dobSync:{lastConfirmedAt:at,status:'LIVE'},sync:{syncedAt:at,freshness:'LIVE'}});
const deferred=()=>{let resolve!:(r:Response)=>void,reject!:(e:Error)=>void;const promise=new Promise<Response>((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};
const text=()=>JSON.stringify(root.toJSON());
async function mount(){const Page=(await import('@/app/operations/guest-intelligence/page')).default;await act(async()=>{root=create(<Page/>)});}
beforeEach(()=>{vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date(late));vi.stubGlobal('window',globalThis);(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;access.profile={permissions:'ALL',properties:'ALL'};access.user={id:'isolated-actor'};access.verification='AUTHENTICATED';});
afterEach(()=>{act(()=>root?.unmount());vi.useRealTimers();vi.unstubAllGlobals();});
it('shows timestamped retained countries before full completion without using retained guest identity, history or balance',async()=>{const pending=deferred();vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):pending.promise));await mount();expect(text()).toContain('Mexico');expect(text()).toContain(early);expect(text()).toContain('retained');expect(text()).not.toContain('Must not appear');expect(text()).not.toContain('9999');expect(text()).toContain('await the full source');});
it('populates confirmed full facts and retains exact financial and country values',async()=>{vi.stubGlobal('fetch',vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():full()))));await mount();expect(text()).toContain('125');expect(text()).toContain(late);expect(text()).toContain('1 COUNTRY');expect(text()).toContain('1 UNRESOLVED');});
it('coalesces same-session full reads without inheriting the unscoped Overview payload cache',async()=>{
 const pending=deferred(),fetch=vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):pending.promise);vi.stubGlobal('fetch',fetch);
 const {loadOverviewGuestIntelligence}=await import('@/lib/overview-guest-intelligence-client');
 const overview=loadOverviewGuestIntelligence();pending.resolve(Response.json({...full(),arrivalOutstanding:999}));await overview;
 fetch.mockImplementation((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():full())));await mount();
 expect(fetch.mock.calls.filter(c=>!c[0].includes('retained'))).toHaveLength(2);expect(text()).toContain('125');expect(text()).not.toContain('999');
});
it('does not overlap 60-second refreshes or repeated retry clicks while details are pending',async()=>{const pending=deferred(),fetch=vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):pending.promise);vi.stubGlobal('fetch',fetch);await mount();await act(async()=>{await vi.advanceTimersByTimeAsync(180000)});expect(fetch.mock.calls.filter(c=>!c[0].includes('retained'))).toHaveLength(1);expect(root.root.findAllByType('button').find(b=>String(b.children).includes('Refreshing guest'))?.props.disabled).toBe(true);});
it('shows explicit timeout feedback and retained evidence instead of indefinite Connecting',async()=>{const pending=deferred();vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):pending.promise));await mount();await act(async()=>{pending.reject(new DOMException('Timeout','TimeoutError'))});expect(text()).toContain('timed out after 45 seconds');expect(text()).toContain('Mexico');expect(text()).not.toContain('"Connecting"');expect(root.root.findAllByType('button').find(b=>String(b.children).includes('Retry guest details'))?.props.disabled).toBe(false);});
it('retains confirmed details after a failed later refresh and never presents historical LIVE status as current',async()=>{let fail=false;vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):fail?Promise.reject(Error('unavailable')):Promise.resolve(Response.json(full()))));await mount();fail=true;await act(async()=>{await vi.advanceTimersByTimeAsync(600001)});expect(text()).toContain('could not be refreshed');expect(text()).toContain('125');expect(text()).toContain('Details retained');expect(text()).toContain('source status at confirmation');});
it('allows an explicit retry after a failed attempt',async()=>{let fail=true;vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):fail?Promise.reject(Error('unavailable')):Promise.resolve(Response.json(full()))));await mount();fail=false;await act(async()=>{root.root.findAllByType('button').find(b=>String(b.children).includes('Retry guest details'))!.props.onClick()});expect(text()).toContain('125');expect(text()).not.toContain('could not be refreshed');});
it('does not allow delayed older retained evidence to replace newer confirmed country or birthday summaries',async()=>{const pending=deferred();vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?pending.promise:Promise.resolve(Response.json(full()))));await mount();await act(async()=>{pending.resolve(Response.json({...retained(),guestCountriesRepresented:{...country,countries:[{code:'US',name:'Older country',count:99}]}}))});expect(text()).not.toContain('Older country');expect(text()).toContain(late);});
it('keeps unavailable evidence unknown rather than deriving birthdays, returning guests or balances from aggregates',async()=>{const pending=deferred();vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json({ok:true,retained:true,date})):pending.promise));await mount();expect(text()).not.toContain('retained · evidence confirmed');expect(text()).toContain('await the full source');});
it('does not fetch or reveal guest data when guest-view or property access is absent',async()=>{access.profile={permissions:[],properties:'ALL'} as any;const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await mount();expect(fetch).not.toHaveBeenCalled();expect(text()).toContain('access is unavailable');});
it('does not begin reads while the session is unverified',async()=>{access.verification='VERIFICATION_UNAVAILABLE';const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await mount();expect(fetch).not.toHaveBeenCalled();});
it('rejects older full data independently of response order and preserves newer facts',async()=>{const {newerGuestDetails}=await import('@/lib/use-guest-intelligence');const current=full() as any,older=full(early) as any;expect(newerGuestDetails(current,older)).toBe(current);expect(newerGuestDetails(current,{...current,date:'2026-10-22'})).toBe(current);});
it('selects each summary using its own confirmation timestamp and does not create metadata or guest fields',async()=>{const {guestSummary,newerGuestSummary}=await import('@/lib/use-guest-intelligence');const a=guestSummary(retained() as any),b=guestSummary({...retained(late),dobSync:{status:'PARTIAL',lastConfirmedAt:early}} as any),next=newerGuestSummary(a,b);expect(next.country?.confirmedAt).toBe(late);expect(next.birthday?.confirmedAt).toBe(early);expect(Object.keys(next).sort()).toEqual(['birthday','country','date']);expect(newerGuestSummary(next,{date:'2026-10-22'})).toBe(next);});

import {readFileSync} from 'node:fs';
it('keeps history controls behind sensitive-data access without changing the protected server route',async()=>{access.profile={permissions:['GUEST_VIEW'],properties:'ALL'} as any;const record={guestID:'isolated-only',reservationID:'isolated-only',guestName:'Isolated record',status:'checked_in',balance:125,currency:'MXN',stayCount:1};vi.stubGlobal('fetch',vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():{...full(),guests:[record]}))));await mount();expect(text()).toContain('HISTORY PERMISSION REQUIRED');expect(root.root.findAllByType('button').some(b=>String(b.children).includes('Full history'))).toBe(false);expect(readFileSync('src/app/api/integrations/cloudbeds/guest-intelligence/history/route.ts','utf8')).toContain('userHasPermissionResolved(user,"GUEST_SENSITIVE_DATA")');});
it('does not render missing DOB confirmation as a confirmed zero birthday count',async()=>{vi.stubGlobal('fetch',vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?{ok:true,retained:true,date}:{...full(),dobSync:{lastConfirmedAt:null,status:'UNAVAILABLE'}}))));await mount();expect(text()).toContain('Birthday confirmation is unavailable');expect(text()).toContain('Not available yet');});
it('only projects country evidence without its own timestamp from a confirmed full response',async()=>{const {guestSummary}=await import('@/lib/use-guest-intelligence');expect(guestSummary({...retained(),nationalityConfirmedAt:undefined} as any).country).toBeUndefined();expect(guestSummary({...full(),nationalityConfirmedAt:undefined} as any).country?.confirmedAt).toBe(late);});

async function rerender(){const Page=(await import('@/app/operations/guest-intelligence/page')).default;await act(async()=>{root.update(<Page/>)});}
const fullCalls=(fetch:ReturnType<typeof vi.fn>)=>fetch.mock.calls.filter(c=>!String(c[0]).includes('retained')&&!String(c[0]).includes('/history'));
it('attempts a fresh full read every 60 seconds instead of reusing a ten-minute completed payload',async()=>{
 let n=0;const fetch=vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():{...full(new Date(Date.now()).toISOString()),arrivalOutstanding:++n*100})));vi.stubGlobal('fetch',fetch);
 await mount();expect(fullCalls(fetch)).toHaveLength(1);expect(text()).toContain('100');
 await act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});expect(fullCalls(fetch)).toHaveLength(2);expect(text()).toContain('200');
 await act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});expect(fullCalls(fetch)).toHaveLength(3);expect(text()).toContain('300');
});
it('manual Retry performs a fresh full read even immediately after success',async()=>{
 let n=0;const fetch=vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():{...full(),arrivalOutstanding:++n*125})));vi.stubGlobal('fetch',fetch);await mount();
 await act(async()=>{root.root.findAllByType('button').find(b=>String(b.children).includes('Retry guest details'))!.props.onClick()});
 expect(fullCalls(fetch)).toHaveLength(2);expect(text()).toContain('250');
});
it('coordinates simultaneous same-lifetime reads but never caches completed full payloads',async()=>{
 const pending=deferred(),fetch=vi.fn(()=>pending.promise);vi.stubGlobal('fetch',fetch);
 const {createGuestIntelligenceSessionReader}=await import('@/lib/overview-guest-intelligence-client');const reader=createGuestIntelligenceSessionReader();
 const a=reader.full(),b=reader.full();expect(fetch).toHaveBeenCalledTimes(1);pending.resolve(Response.json(full()));await Promise.all([a,b]);
 fetch.mockImplementation(async()=>Response.json(full()));await reader.full();expect(fetch).toHaveBeenCalledTimes(2);reader.dispose();await expect(reader.full()).rejects.toMatchObject({name:'AbortError'});
});
it('does not inherit a completed response after logout and login as a different user',async()=>{
 const b=deferred();let second=false;const fetch=vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):second?b.promise:Promise.resolve(Response.json({...full(),arrivalOutstanding:1111})));vi.stubGlobal('fetch',fetch);
 await mount();expect(text()).toContain('1,111');access.verification='CONFIRMED_UNAUTHENTICATED';await rerender();expect(text()).not.toContain('1,111');
 second=true;access.user={id:'isolated-second-actor'};access.verification='AUTHENTICATED';await rerender();expect(text()).not.toContain('1,111');expect(fullCalls(fetch)).toHaveLength(2);
 await act(async()=>{b.resolve(Response.json({...full(),arrivalOutstanding:2222}))});expect(text()).toContain('2,222');expect(text()).not.toContain('1,111');
});
it('does not reuse a completed response when the same user logs out and back in',async()=>{
 let n=0;const fetch=vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():{...full(),arrivalOutstanding:++n*500})));vi.stubGlobal('fetch',fetch);await mount();
 access.verification='CONFIRMED_UNAUTHENTICATED';await rerender();access.verification='AUTHENTICATED';await rerender();expect(fullCalls(fetch)).toHaveLength(2);expect(text()).toContain('1,000');
});
it('ignores and aborts a previous user full request that completes after a session switch',async()=>{
 const old=deferred(),next=deferred();let n=0;const signals:AbortSignal[]=[];vi.stubGlobal('fetch',vi.fn((url:string,options:RequestInit)=>{if(url.includes('retained'))return Promise.resolve(Response.json(retained()));signals.push(options.signal as AbortSignal);return ++n===1?old.promise:next.promise;}));
 await mount();access.user={id:'isolated-next'};await rerender();expect(signals[0].aborted).toBe(true);
 await act(async()=>{next.resolve(Response.json({...full(),arrivalOutstanding:2222}))});await act(async()=>{old.resolve(Response.json({...full(),arrivalOutstanding:1111}))});
 expect(text()).toContain('2,222');expect(text()).not.toContain('1,111');
});
it('does not reuse a pending retained summary from a previous session',async()=>{
 const old=deferred(),next=deferred();let n=0;vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('retained')?++n===1?old.promise:next.promise:new Promise(()=>{})));
 await mount();access.user={id:'isolated-next'};await rerender();
 await act(async()=>{next.resolve(Response.json({...retained(),guestCountriesRepresented:{...country,countries:[{code:'CA',name:'New session country',count:2}]}}))});
 await act(async()=>{old.resolve(Response.json({...retained(late),guestCountriesRepresented:{...country,countries:[{code:'US',name:'Old session country',count:2}]}}))});
 expect(text()).toContain('New session country');expect(text()).not.toContain('Old session country');
});
it.each(['custom permission','role','property scope'])('invalidates data when the same user changes %s',async kind=>{
 const next=deferred();let n=0;const fetch=vi.fn((url:string)=>url.includes('retained')?Promise.resolve(Response.json(retained())):++n===1?Promise.resolve(Response.json({...full(),arrivalOutstanding:1111})):next.promise);vi.stubGlobal('fetch',fetch);await mount();
 if(kind==='custom permission')access.profile={...access.profile,permissions:['GUEST_VIEW']} as any;
 if(kind==='role')access.user={...access.user,role:'Reception'} as any;
 if(kind==='property scope')access.profile={...access.profile,properties:['8335835769864192']} as any;
 await rerender();expect(text()).not.toContain('1,111');expect(fullCalls(fetch)).toHaveLength(2);
 await act(async()=>{next.resolve(Response.json({...full(),arrivalOutstanding:2222}))});expect(text()).toContain('2,222');
});
it.each(['guest permission','property access','unverified session'])('immediately hides guest information and prevents reads after %s removal',async kind=>{
 const fetch=vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():{...full(),arrivalOutstanding:1111})));vi.stubGlobal('fetch',fetch);await mount();const before=fetch.mock.calls.length;
 if(kind==='guest permission')access.profile={...access.profile,permissions:[]} as any;
 if(kind==='property access')access.profile={...access.profile,properties:['other-property']} as any;
 if(kind==='unverified session')access.verification='VERIFICATION_UNAVAILABLE';
 await rerender();expect(text()).not.toContain('1,111');expect(text()).not.toContain('Mexico');expect(text()).toContain('access is unavailable');await act(async()=>{await vi.advanceTimersByTimeAsync(120000)});expect(fetch).toHaveBeenCalledTimes(before);
});
it('verification recovery starts a fresh access lifetime and does not resurrect its earlier response',async()=>{
 let n=0;const fetch=vi.fn((url:string)=>Promise.resolve(Response.json(url.includes('retained')?retained():{...full(),arrivalOutstanding:++n*100})));vi.stubGlobal('fetch',fetch);await mount();
 access.verification='VERIFICATION_UNAVAILABLE';await rerender();access.verification='AUTHENTICATED';await rerender();expect(fullCalls(fetch)).toHaveLength(2);expect(text()).toContain('200');
});
it('clears sensitive history and ignores pending history after permission revocation',async()=>{
 const history=deferred(),record={guestID:'isolated-history',reservationID:'isolated-record',guestName:'Isolated record',status:'checked_in',balance:125,currency:'MXN',stayCount:1};let historySignal:AbortSignal|undefined;
 vi.stubGlobal('fetch',vi.fn((url:string,options:RequestInit)=>{if(url.includes('/history')){historySignal=options.signal as AbortSignal;return history.promise;}return Promise.resolve(Response.json(url.includes('retained')?retained():{...full(),guests:[record]}));}));await mount();
 await act(async()=>{root.root.findAllByType('button').find(b=>String(b.children).includes('Full history'))!.props.onClick()});
 access.profile={...access.profile,permissions:['GUEST_VIEW']} as any;await rerender();expect(historySignal?.aborted).toBe(true);
 await act(async()=>{history.resolve(Response.json({ok:true,stays:[{reservationID:'isolated-old-stay',checkIn:'1901-01-01',checkOut:'1901-01-02',status:'checked_out'}]}))});
 expect(text()).not.toContain('1901-01-01');expect(text()).toContain('HISTORY PERMISSION REQUIRED');
});
it.each(['nationality','DOB','full source'])('rejects regressing %s evidence while retaining existing confirmed values',async kind=>{
 const {newerGuestDetails}=await import('@/lib/use-guest-intelligence');const current=full() as any,next={...current,arrivalOutstanding:999};
 if(kind==='nationality')next.nationalityConfirmedAt=early;if(kind==='DOB')next.dobSync={status:'PARTIAL',lastConfirmedAt:early};if(kind==='full source')next.sync={syncedAt:early,freshness:'LIVE'};
 expect(newerGuestDetails(current,next)).toBe(current);
});
it('preserves independent country and birthday clocks when only one source advances',async()=>{
 const {guestSummary,newerGuestSummary}=await import('@/lib/use-guest-intelligence');
 const current=guestSummary(full() as any),incoming=guestSummary({...full(),nationalityConfirmedAt:early,dobSync:{lastConfirmedAt:'2026-10-23T17:00:00Z',status:'PARTIAL'},upcomingBirthdays:[{guestID:'isolated-birthday'}]} as any);
 const next=newerGuestSummary(current,incoming);expect(next.country?.confirmedAt).toBe(late);expect(next.birthday?.confirmedAt).toBe('2026-10-23T17:00:00Z');expect(next.birthday?.count).toBeNull();expect(next.birthday?.phase).toBe('INCOMPLETE');expect(next.birthday?.status).toBe('PARTIAL');
});


it("finds authorized guest records beyond the first sixteen without requesting more data",async()=>{
 const guests=Array.from({length:20},(_,i)=>({guestID:'guest-'+i,reservationID:'BOOK-'+i,guestName:'Example '+i,status:'checked_in'}));
 const read=vi.fn((url:string)=>Promise.resolve(Response.json(url.includes("retained")?retained():{...full(),guests})));
 vi.stubGlobal("fetch",read);
 await mount();
 const before=read.mock.calls.length;
 const find=async(value:string)=>act(async()=>root.root.findByProps({type:"search"}).props.onChange({target:{value}}));
 await find('book-19');
 expect(text()).toContain("Example 19");
 await find('unmatched');
 expect(text()).toContain("No guest matches this search.");
 await find('');
 expect(text()).toContain("Example 0");
 expect(read).toHaveBeenCalledTimes(before);
});
