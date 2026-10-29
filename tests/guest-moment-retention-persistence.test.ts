import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {applyGuestMomentRetentionOptOut,applyGuestMomentObservation,applyGuestMomentDecision,mergeGuestMomentState,normalizeGuestMomentState,type GuestMomentRecord} from '@/domain/guest-moments';
const auth=vi.hoisted(()=>({signedIn:true,role:'Owner',properties:'ALL' as string[]|'ALL'}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'SYN-SESSION'})})}));
vi.mock('@/server/access-control',async()=>{
 const actual=await vi.importActual<typeof import('@/server/access-control')>('@/server/access-control');
 const {rolePermissions}=await import('@/config/access/permissions');
 return {...actual,resolvedAccessProfileForUser:async()=>({id:'SYN-PROFILE',properties:auth.properties,permissions:rolePermissions[auth.role as keyof typeof rolePermissions]??[]})};
});
vi.mock('@/server/house-store',async()=>{
 const actual=await vi.importActual<typeof import('@/server/house-store')>('@/server/house-store');
 return {...actual,sessionUser:async()=>auth.signedIn?{id:'SYN-ACTOR',userCode:'SYN',displayName:'Synthetic '+auth.role,role:auth.role,active:true,createdAt:'2026-10-28T12:00:00Z'}:null};
});
vi.mock('@/server/birthday-activation-three-s',()=>({assertBirthdayActionable:vi.fn(async()=>{}),birthdayActivationIsActive:async()=>true,syncBirthdayActivationIfActive:async()=>null}));
import * as storage from '@/server/house-store';
import {getGuestMoment,readGuestMoments,saveGuestMoment,saveGuestMomentState} from '@/server/guest-moment-store';
import {optOutGuestMomentRetention,addGuestMomentObservation,decideGuestMoment} from '@/server/guest-moment-service';
import {listOperationalEvents} from '@/server/binding-store';
import {GET,POST} from '@/app/api/guest-moments/route';
import {PUT as sharedPut} from '@/app/api/shared/[scope]/route';
const key='SYN-RETENTION:SYN-GUEST',otherKey='SYN-UNRELATED:SYN-OTHER';
const user={id:'SYN-ACTOR',userCode:'SYN',displayName:'Synthetic Owner',role:'Owner',active:true,createdAt:'2026-10-28T12:00:00Z'};
const profile={id:'SYN',mode:'ROLE' as const,label:'Synthetic',permissions:'ALL' as const,properties:'ALL' as const};
const base=():GuestMomentRecord=>({key,kind:'BIRTHDAY',activationRequirementId:'SYN-ACTIVATION',reservationID:'SYN-RETENTION',guestID:'SYN-GUEST',guestName:'SYNTHETIC ONLY',birthdayDate:'2026-10-29',operatingDate:'2026-10-28',createdAt:'2026-10-28T12:00:00Z',status:'AUTHORIZED',personalizationRetention:'ALLOWED',sourceFacts:{source:'CLOUDBEDS',reservationID:'SYN-RETENTION',guestID:'SYN-GUEST',guestName:'SYNTHETIC ONLY',birthdayDate:'2026-10-29',birthdayInDays:1,checkIn:'2026-10-28',checkOut:'2026-10-30',status:'checked_in',capturedAt:'2026-10-28T12:00:00Z'},observations:[{id:'SYN-NOTE',sourceFunction:'Front Desk',actor:'Synthetic Reception',createdAt:'2026-10-28T12:00:00Z',actualContext:'ALONE',socialContext:'PRIVATE',note:'SYNTHETIC REMOVAL SENTINEL'}],decision:{fact:'SYNTHETIC FACT',recommendation:'SYNTHETIC RECOMMENDATION',plan:'SYNTHETIC PLAN',owner:'Front Desk',readyBy:'Later',estimatedSpendMxn:0,decidedAt:'2026-10-28T12:00:00Z',decidedBy:'Synthetic Owner',work:[],generatedTaskIds:[]}});
async function raw(){return (await storage.getSharedDocument('guest-moments'))!.state as Record<string,GuestMomentRecord>}
function cleared(r:GuestMomentRecord){expect(r.personalizationRetention).toBe('DO_NOT_RETAIN');expect(r.observations).toEqual([]);expect(r.decision).toBeUndefined();expect(JSON.stringify(r)).not.toContain('SYNTHETIC REMOVAL SENTINEL');expect(r.sourceFacts).toEqual(base().sourceFacts);expect(r.activationRequirementId).toBe('SYN-ACTIVATION');expect(r.retentionOptOutBy).toBeTruthy();}
beforeEach(async()=>{auth.signedIn=true;auth.role='Owner';auth.properties='ALL';const doc=await storage.getSharedDocument('guest-moments');expect((await storage.saveSharedDocument('guest-moments',{[key]:base(),[otherKey]:{...base(),key:otherKey,reservationID:'SYN-UNRELATED'}},doc?.revision??0,'SYSTEM · Synthetic fixture')).ok).toBe(true)});
afterEach(()=>vi.restoreAllMocks());
it('persists real service opt-out in isolated storage and independently reads the raw canonical document',async()=>{
 const before=await raw(),result=await optOutGuestMomentRetention(key,user);cleared(result);cleared((await raw())[key]);cleared((await getGuestMoment(key))!);expect((await raw())[otherKey]).toEqual(before[otherKey]);
 const events=await listOperationalEvents({entityId:'SYN-RETENTION',limit:100});const audit=events.filter(e=>e.eventType==='GUEST_MOMENT_PERSONALIZATION_RETENTION_OPT_OUT');expect(audit.length).toBeGreaterThan(0);expect(JSON.stringify(audit)).not.toMatch(/SYNTHETIC (REMOVAL SENTINEL|FACT|PLAN|RECOMMENDATION)/);
});
it.each([false,true])('prevents stale-client content restoration in merge direction %s',reverse=>{
 const stale=base(),opted=applyGuestMomentRetentionOptOut(stale,'Synthetic Owner','2026-10-28T13:00:00Z');const r=mergeGuestMomentState(reverse?{[key]:stale}:{[key]:opted},reverse?{[key]:opted}:{[key]:stale});cleared(r[key]);expect(r[key].retentionOptOutAt).toBe('2026-10-28T13:00:00Z');
});
it('normalizes an inherited dirty opt-out without exposing its old observations or plan',()=>{const r=normalizeGuestMomentState({[key]:{...base(),personalizationRetention:'DO_NOT_RETAIN',retentionOptOutBy:'Synthetic Owner'}});cleared(r[key])});
it('retries a real revision conflict without allowing the older writer to resurrect content',async()=>{
 const stale=base(),original=storage.saveSharedDocument;let injected=false;
 vi.spyOn(storage,'saveSharedDocument').mockImplementation(async(scope,state,revision,actor,retain)=>{
  if(scope==='guest-moments'&&!injected){injected=true;const current=await storage.getSharedDocument(scope);expect((await original(scope,{...(current!.state as object),[key]:applyGuestMomentRetentionOptOut(stale,'Synthetic Other','2026-10-28T13:00:00Z')},current!.revision,'SYSTEM · Synthetic concurrent withdrawal')).ok).toBe(true)}
  return original(scope,state,revision,actor,retain);
 });
 await saveGuestMoment(stale,'SYSTEM · Synthetic stale client');expect(injected).toBe(true);cleared((await raw())[key]);
 await saveGuestMomentState({[key]:stale},'SYSTEM · Synthetic bulk retry');cleared((await raw())[key]);
});
it('keeps repeated opt-out safe and preserves the original withdrawal attribution',async()=>{
 await optOutGuestMomentRetention(key,user);const first=(await raw())[key];await optOutGuestMomentRetention(key,{...user,displayName:'Synthetic Second Reader'});cleared((await raw())[key]);expect((await raw())[key].retentionOptOutAt).toBe(first.retentionOptOutAt);expect((await raw())[key].retentionOptOutBy).toBe(first.retentionOptOutBy);
});
it('rejects subsequent observation and planning writes while retention is disabled',async()=>{
 await optOutGuestMomentRetention(key,user);const before=await raw();await expect(addGuestMomentObservation({key,sourceFunction:'Front Desk',actualContext:'ALONE',socialContext:'PRIVATE',note:'SYNTHETIC NEW NOTE'},user)).rejects.toThrow(/final disposition|not to retain/);
 await expect(decideGuestMoment({key,...base().decision!},user,profile)).rejects.toThrow(/final disposition|not to retain/);expect(await raw()).toEqual(before);
 expect(()=>applyGuestMomentObservation(before[key],base().observations[0])).toThrow();expect(()=>applyGuestMomentDecision(before[key],base().decision!)).toThrow();
});
it('does not report success if a persistence adapter returns HTTP-style success without the required stored removal',async()=>{
 const original=storage.saveSharedDocument;vi.spyOn(storage,'saveSharedDocument').mockImplementation(async(scope,state,revision,actor,retain)=>scope==='guest-moments'?{ok:true as const,document:{scope,revision:revision+1,state,updatedAt:new Date().toISOString(),updatedBy:actor}}:original(scope,state,revision,actor,retain));
 await expect(optOutGuestMomentRetention(key,user)).rejects.toThrow('could not be confirmed in canonical storage');expect((await raw())[key].observations.length).toBe(1);
});
it('survives API refresh, reauthentication and a second authorized reader',async()=>{
 const response=await POST(new Request('http://synthetic.local/api/guest-moments',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'OPT_OUT_PERSONALIZATION',key})}));expect(response.status).toBe(200);cleared((await response.json()).record);
 auth.signedIn=false;expect((await GET()).status).toBe(401);auth.signedIn=true;auth.role='Reception';const read=await GET();expect(read.status).toBe(200);cleared((await read.json()).state[key]);cleared((await readGuestMoments()).state[key]);cleared((await raw())[key]);
});
it.each(['signed out','wrong property','Volunteer','Bar'])('preserves the opt-out authorization denial for %s',async boundary=>{
 if(boundary==='signed out')auth.signedIn=false;else if(boundary==='wrong property')auth.properties=['OTHER'];else auth.role=boundary;
 const before=await raw();const response=await POST(new Request('http://synthetic.local/api/guest-moments',{method:'POST',body:JSON.stringify({action:'OPT_OUT_PERSONALIZATION',key})}));expect([401,403]).toContain(response.status);expect(await raw()).toEqual(before);
});
it('requires the immutable existing canonical record rather than creating one from a supplied key',async()=>{const before=await raw();await expect(optOutGuestMomentRetention('SYN-MISSING',user)).rejects.toThrow('not found');expect(await raw()).toEqual(before)});
it('denies old generic shared-state clients rather than restoring removed content',async()=>{
 const stale=await raw();await optOutGuestMomentRetention(key,user);const current=await storage.getSharedDocument('guest-moments');
 const response=await sharedPut(new Request('http://synthetic.local/api/shared/guest-moments',{method:'PUT',body:JSON.stringify({state:stale,expectedRevision:current!.revision})}),{params:Promise.resolve({scope:'guest-moments'})});
 expect(response.status).toBe(409);expect(await response.json()).toMatchObject({error:expect.stringContaining('server-owned')});cleared((await raw())[key]);
});
