import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),roster:vi.fn(),horizon:vi.fn(),denyHistory:false}));
vi.mock('@/server/live-source-policy',()=>({liveSourceRefreshAllowed:()=>true}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)??null),
 saveSharedDocument:async(scope:string,state:any,revision:number)=>{
  if(f.denyHistory&&scope.includes('inactive-history')||(f.docs.get(scope)?.revision??0)!==revision)return{ok:false};
  const document={scope,state:structuredClone(state),revision:revision+1};f.docs.set(scope,document);return{ok:true,document};
 },
}));
vi.mock('@/server/cloudbeds-inhouse-guest-roster',()=>({getCloudbedsInHouseGuestRoster:f.roster}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:f.horizon}));
const property='8335835769864192',scope=`canonical:${property}:guest-dob-current-v1`,at='2026-11-03T17:00:00.000Z';
const guest={guestID:'synthetic-departed',reservationID:'synthetic-old-stay',guestName:'Synthetic',birthDate:'1990-01-01',status:'checked_out',checkIn:'2026-10-01',checkOut:'2026-10-03'};
const history={original:{guest,evidence:'DOB_PRESENT',observedAt:at,confirmedAt:at}};
const diagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:true};
const quality={status:'COMPLETE',expectedPopulation:0,observedPopulation:0,confirmedDobs:0,unresolved:0,populationComplete:true};
const input={date:'2026-11-03',horizonEnd:'2026-11-09',expectedGuests:0,fallbackGuests:[]};
beforeEach(()=>{
 vi.resetModules();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-03T18:00:00Z');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);f.docs.clear();f.denyHistory=false;
 f.roster.mockReset().mockResolvedValue({guests:[],evidence:{},populationComplete:true,diagnostics:{dob:diagnostics}});
 f.horizon.mockReset().mockResolvedValue({guests:[],upcomingBirthdays:[],evidence:{},populationComplete:true,diagnostics});
 f.docs.set(scope,{revision:1,state:{schemaVersion:1,date:input.date,horizonEnd:input.horizonEnd,lastAttemptAt:at,status:'COMPLETE',roster:{guests:[],quality,diagnostics,confirmedAt:at,inactiveEvidence:history},birthdays:{guests:[],upcomingBirthdays:[],quality,diagnostics,confirmedAt:at}}});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()});
it('executes the byte-identical public writer from 71206288, not a simulation of its save',()=>{
 expect(createHash('sha256').update(readFileSync('tests/fixtures/dob-public-writer/snapshot.ts')).digest('hex')).toBe('b880cdb71cd8a112657e7e537ea438d7ae0bfed1ea830858a7e05509baf10e78');
});
it.each(['delayed','rollback'] as const)('protects inactive evidence when the actual old writer completes during %s',async mode=>{
 const old=await import('./fixtures/dob-public-writer/snapshot'),current=await import('@/server/cloudbeds-dob-snapshot'),{readCloudbedsDobInactiveHistory}=await import('@/server/cloudbeds-dob-history');
 let release!:()=>void;const wait=new Promise<void>(r=>release=r);let started!:()=>void;const began=new Promise<void>(r=>started=r);
 let pending:Promise<unknown>|undefined;
 if(mode==='delayed'){f.roster.mockImplementationOnce(async()=>{started();await wait;return{guests:[],evidence:{},populationComplete:true,diagnostics:{dob:diagnostics}}});pending=old.getCloudbedsDobSnapshot(input,true);await began;}
 await current.getCloudbedsDobSnapshot(input,true);expect(await readCloudbedsDobInactiveHistory()).toEqual(history);
 if(pending){release();await pending;}else{vi.setSystemTime('2026-11-03T18:11:00Z');await old.getCloudbedsDobSnapshot(input,true);}
 expect(f.docs.get(scope).state.roster).not.toHaveProperty('inactiveEvidence');
 expect(await readCloudbedsDobInactiveHistory()).toEqual(history);
 // A cold candidate process after rollback finds the same independent history.
 vi.resetModules();const cold=await import('@/server/cloudbeds-dob-history');expect(await cold.readCloudbedsDobInactiveHistory()).toEqual(history);
 const writer=await import('@/server/cloudbeds-dob-snapshot');vi.setSystemTime('2026-11-03T18:22:00Z');await writer.getCloudbedsDobSnapshot(input,true);expect(await cold.readCloudbedsDobInactiveHistory()).toEqual(history);
});
it('unions concurrent observations and retries without replacing an original record or timestamp',async()=>{
 const {preserveCloudbedsDobInactiveHistory,readCloudbedsDobInactiveHistory}=await import('@/server/cloudbeds-dob-history');
 const newer={original:{...history.original,observedAt:'2026-11-03T17:30:00.000Z'}} as any;
 await Promise.all([preserveCloudbedsDobInactiveHistory(history as any),preserveCloudbedsDobInactiveHistory(newer)]);
 await preserveCloudbedsDobInactiveHistory(newer);await preserveCloudbedsDobInactiveHistory(history as any);
 const records=await readCloudbedsDobInactiveHistory();expect(Object.values(records)).toHaveLength(2);expect(Object.values(records)).toContainEqual(history.original);expect(Object.values(records)).toContainEqual(newer.original);
});
it('fails before refresh or current-state commitment if historical retention cannot be persisted',async()=>{
 f.denyHistory=true;const before=structuredClone(f.docs.get(scope)),{getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');
 await expect(getCloudbedsDobSnapshot(input,true)).rejects.toThrow('retained history changed');expect(f.docs.get(scope)).toEqual(before);expect(f.roster).not.toHaveBeenCalled();
});
