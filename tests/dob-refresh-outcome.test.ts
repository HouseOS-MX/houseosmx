import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({doc:null as any,roster:vi.fn(),horizon:vi.fn(),deny:false}));
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async()=>structuredClone(f.doc),saveSharedDocument:async(_scope:string,state:any,revision:number)=>{if(f.deny)return{ok:false};f.doc={revision:revision+1,state:structuredClone(state)};return{ok:true,document:f.doc};}}));
vi.mock('@/server/cloudbeds-inhouse-guest-roster',()=>({getCloudbedsInHouseGuestRoster:f.roster}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:f.horizon}));
const guests=Array.from({length:93},(_,i)=>({reservationID:'SYNTH-R-'+i,guestID:'SYNTH-G-'+i,guestName:'Synthetic '+i,birthDate:i<68?'1990-01-01':null,status:'checked_in',checkIn:'2026-11-01',checkOut:'2026-11-05'}));
const evidence=Object.fromEntries(guests.map(g=>['g:'+g.guestID,g.birthDate?'DOB_PRESENT':'DOB_ABSENT_CONFIRMED']));
const diag={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:true,unresolved:0,complete:true};
const input={date:'2026-11-03',horizonEnd:'2026-11-09',expectedGuests:89,fallbackGuests:guests as any};
beforeEach(()=>{vi.resetModules();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-03T14:00:00Z'));f.doc=null;f.deny=false;f.roster.mockReset().mockResolvedValue({guests,evidence,populationComplete:false,diagnostics:{dob:diag}});f.horizon.mockReset().mockResolvedValue({guests:[],upcomingBirthdays:[],evidence:{},populationComplete:true,diagnostics:diag});});
afterEach(()=>vi.useRealTimers());
it('durably distinguishes successful partial coverage while preserving 93/89 and the ten-minute source clock',async()=>{
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');const first=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(first).toMatchObject({status:'PARTIAL',refreshSucceeded:true,roster:{quality:{observedPopulation:93,expectedPopulation:89,populationComplete:false}}});expect(first.roster.confirmedAt).toBeNull();
 vi.setSystemTime(new Date('2026-11-03T14:05:00Z'));const second=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(second).toEqual(first);expect(f.roster).toHaveBeenCalledOnce();expect(second.lastAttemptAt).toBe('2026-11-03T14:00:00.000Z');
});
it.each(['roster','horizon'] as const)('retains data but exposes a real %s failure instead of a coverage warning',async source=>{
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');const first=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});f[source].mockRejectedValue(Error('synthetic unavailable'));vi.setSystemTime(new Date('2026-11-03T14:10:01Z'));
 const failed=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(failed.refreshSucceeded).toBe(false);expect(failed.status).toBe('PARTIAL');expect(failed.roster.guests).toEqual(first.roster.guests);expect(failed.roster.confirmedAt).toBe(first.roster.confirmedAt);
});
it('does not infer success from a legacy cached PARTIAL snapshot without execution evidence',async()=>{
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');await getCloudbedsDobSnapshot(input);expect(f.doc.state).not.toHaveProperty('refreshSucceeded');f.roster.mockClear();const strict=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(f.roster).toHaveBeenCalledOnce();expect(strict.refreshSucceeded).toBe(true);
});
it('leaves the normal DOB reader result shape unchanged',async()=>{
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');expect(await getCloudbedsDobSnapshot(input)).not.toHaveProperty('refreshSucceeded');
});
it('keeps failed supporting persistence blocking instead of returning an uncommitted success',async()=>{
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');f.deny=true;await expect(getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true})).rejects.toThrow('changed during synchronization');expect(f.doc).toBeNull();
});

it('durably retains request failure provenance and projects cached/coalesced origins without extra refreshes',async()=>{
 const {supportingRequestDiagnostic,supportingRefreshFailed}=await import('@/server/supporting-refresh-outcome');
 const original=await f.roster();let release!:()=>void;const pending=new Promise<void>(resolve=>release=resolve);
 f.roster.mockImplementation(async()=>{const diagnostic=supportingRequestDiagnostic('getGuestsByFilter');diagnostic.response(401);diagnostic.failure();supportingRefreshFailed();await pending;return original;});f.roster.mockClear();
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');const first=getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});await vi.waitFor(()=>expect(f.roster).toHaveBeenCalledOnce());const joined=getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});release();const [fresh,coalesced]=await Promise.all([first,joined]);
 expect(fresh.refreshSucceeded).toBe(false);expect(fresh.refreshFailureDiagnostics?.failures[0]).toMatchObject({endpoint:'getGuestsByFilter',httpStatus:401,category:'AUTHENTICATION',origin:'FRESH'});
 expect(coalesced.refreshFailureDiagnostics?.failures[0].origin).toBe('COALESCED');const stored=structuredClone(f.doc);vi.setSystemTime(new Date('2026-11-03T14:05:00Z'));const cached=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(cached.refreshFailureDiagnostics?.failures[0].origin).toBe('CACHED');expect(cached.lastAttemptAt).toBe(fresh.lastAttemptAt);expect(cached.roster).toEqual(fresh.roster);expect(f.doc).toEqual(stored);expect(f.roster).toHaveBeenCalledOnce();expect(f.horizon).toHaveBeenCalledOnce();
});
it('does not invent details for a legacy failed supporting snapshot or refresh it for instrumentation',async()=>{
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});f.doc.state.refreshSucceeded=false;delete f.doc.state.refreshFailureDiagnostics;const stored=structuredClone(f.doc);f.roster.mockClear();const cached=await getCloudbedsDobSnapshot(input,false,{requireRefreshOutcome:true});expect(cached.refreshFailureDiagnostics?.failures).toEqual([{endpoint:'UNKNOWN',httpStatus:null,category:'NOT_RETAINED',durationMs:null,attemptCount:null,origin:'CACHED',occurrences:1}]);expect(cached.refreshSucceeded).toBe(false);expect(f.doc).toEqual(stored);expect(f.roster).not.toHaveBeenCalled();
});

it.each(['roster','horizon'] as const)('does not renew %s confirmation or erase retained birthdays after a caught supporting failure',async source=>{
 const active={...guests[0],birthDate:'1990-11-03'};
 f.roster.mockResolvedValue({guests:[active],evidence:{['g:'+active.guestID]:'DOB_PRESENT'},populationComplete:true,diagnostics:{dob:diag}});
 f.horizon.mockResolvedValue({guests:[active],upcomingBirthdays:[active],evidence:{['g:'+active.guestID]:'DOB_PRESENT'},populationComplete:true,diagnostics:diag});
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{supportingRefreshFailed}=await import('@/server/supporting-refresh-outcome');const one={...input,expectedGuests:1,fallbackGuests:[active] as any};const first=await getCloudbedsDobSnapshot(one,false,{requireRefreshOutcome:true});const good=await f[source]();f[source].mockImplementation(async()=>{supportingRefreshFailed();return good});vi.setSystemTime(new Date('2026-11-03T14:10:01Z'));
 const failed=await getCloudbedsDobSnapshot(one,false,{requireRefreshOutcome:true});expect(failed.refreshSucceeded).toBe(false);expect(failed[source==='roster'?'roster':'birthdays'].confirmedAt).toBe(first[source==='roster'?'roster':'birthdays'].confirmedAt);expect(failed.birthdays.upcomingBirthdays).toHaveLength(1);expect(failed.status).toBe('PARTIAL');
});
it('does not turn a caught failed empty horizon into zero birthdays or renew confirmation',async()=>{
 const active={...guests[0],birthDate:'1990-11-03'};f.roster.mockResolvedValue({guests:[active],evidence:{['g:'+active.guestID]:'DOB_PRESENT'},populationComplete:true,diagnostics:{dob:diag}});f.horizon.mockResolvedValue({guests:[active],upcomingBirthdays:[active],evidence:{['g:'+active.guestID]:'DOB_PRESENT'},populationComplete:true,diagnostics:diag});
 const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),{supportingRefreshFailed}=await import('@/server/supporting-refresh-outcome');const one={...input,expectedGuests:1,fallbackGuests:[active] as any},first=await getCloudbedsDobSnapshot(one,false,{requireRefreshOutcome:true});vi.setSystemTime(new Date('2026-11-03T14:10:01Z'));f.horizon.mockImplementation(async()=>{supportingRefreshFailed();return{guests:[],upcomingBirthdays:[],evidence:{},populationComplete:true,diagnostics:diag}});
 const failed=await getCloudbedsDobSnapshot(one,false,{requireRefreshOutcome:true});expect(failed.refreshSucceeded).toBe(false);expect(failed.birthdays.upcomingBirthdays).toHaveLength(1);expect(failed.birthdays.confirmedAt).toBe(first.birthdays.confirmedAt);expect(failed.birthdays.quality.populationComplete).toBe(false);
});
