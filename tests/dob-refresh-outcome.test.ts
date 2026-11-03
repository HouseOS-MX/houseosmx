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
