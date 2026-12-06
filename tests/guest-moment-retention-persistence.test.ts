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
vi.mock('@/server/birthday-activation-three-s',()=>({birthdayPlanningMoment:async(key:string)=>{const {getGuestMoment}=await import("@/server/guest-moment-store");return getGuestMoment(key)},assertBirthdayActionable:vi.fn(async()=>{}),birthdayActivationIsActive:async()=>true,syncBirthdayActivationIfActive:vi.fn(async()=>null)}));
import * as storage from '@/server/house-store';
import {getGuestMoment,readGuestMoments,saveGuestMoment,saveGuestMomentState} from '@/server/guest-moment-store';
import {optOutGuestMomentRetention,addGuestMomentObservation,decideGuestMoment} from '@/server/guest-moment-service';
import {listOperationalEvents} from '@/server/binding-store';
import {GET,POST} from '@/app/api/guest-moments/route';
import {syncBirthdayActivationIfActive} from '@/server/birthday-activation-three-s';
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

it('shares a pre-arrival draft across staff and protects it against stale saves and duplicate requests',async()=>{
 const source={...base(),status:'OBSERVING' as const,decision:undefined};
 const doc=await storage.getSharedDocument('guest-moments');
 await storage.saveSharedDocument('guest-moments',{[key]:source},doc!.revision,'Synthetic setup');
 const body={action:'SAVE_PRE_ARRIVAL_PLAN',key,birthdayDate:source.birthdayDate,plan:'Prepare a card',requestId:'00000000-0000-4000-8000-000000000001',baseVersion:''};
 const post=(payload:typeof body)=>POST(new Request('http://synthetic.local/api/guest-moments',{method:'POST',body:JSON.stringify(payload)}));
 auth.role='Reception';
 expect((await post(body)).status).toBe(200);
 const first=await readGuestMoments();
 expect((await post(body)).status).toBe(200);expect((await readGuestMoments()).revision).toBe(first.revision);
 auth.role='Owner';
 expect((await (await GET()).json()).state[key].preArrivalPlan.text).toBe(body.plan);
 auth.role='Reception';
 expect((await post({...body,plan:'Overwrite',requestId:'00000000-0000-4000-8000-000000000002'})).status).toBe(409);
 expect(first.state[key].decision).toBeUndefined();expect(first.state[key].status).toBe('OBSERVING');
 await optOutGuestMomentRetention(key,user);expect((await raw())[key].preArrivalPlan).toBeUndefined();
});
it('opens saved Guest Moments without provider calls, reconciliation, audit writes or revision changes',async()=>{
 const before=await storage.getSharedDocument('guest-moments'),events=await listOperationalEvents();
 const write=vi.spyOn(storage,'saveSharedDocument'),network=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected provider call'));
 const response=await GET();expect(response.status).toBe(200);expect((await response.json()).state[key].guestID).toBe(base().guestID);
 expect(write).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();expect(await storage.getSharedDocument('guest-moments')).toEqual(before);expect(await listOperationalEvents()).toEqual(events);
 write.mockRestore();network.mockRestore();
});
it.each(['APPROVED','DECLINED'])('reads saved %s approval truth without silently creating work or audit records',async status=>{
 const doc=await storage.getSharedDocument('guest-moments'),r={...base(),status:'AWAITING_APPROVAL',decision:{...base().decision!,approvalId:'SYN-APPROVAL'}};
 await storage.saveSharedDocument('guest-moments',{...(doc!.state as object),[key]:r},doc!.revision,'SYSTEM · Synthetic seed');
 const approvals=await storage.getSharedDocument('approvals-v1');await storage.saveSharedDocument('approvals-v1',{approvals:[{id:'SYN-APPROVAL',status}]},approvals?.revision||0,'SYSTEM · Synthetic seed');
 const before=await raw(),write=vi.spyOn(storage,'saveSharedDocument'),network=vi.spyOn(globalThis,'fetch');
 const response=await GET();expect(response.status).toBe(200);expect((await response.json()).state[key].status).toBe(status==='APPROVED'?'AUTHORIZED':'PLAN_READY');expect(await raw()).toEqual(before);expect(write).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();
});
it('reports a failed saved read as unavailable instead of an empty successful list',async()=>{
 const read=vi.spyOn(storage,'getSharedDocument').mockRejectedValueOnce(Error('Synthetic storage timeout'));
 const response=await GET();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,error:expect.stringContaining('unavailable')});read.mockRestore();
});
it('saves an explicit plan and returns the same canonical fields to a fresh second authorized reader',async()=>{
 const original=base(),unrelated=(await raw())[otherKey];delete original.activationRequirementId;delete original.decision;original.status='OBSERVING';original.sourceFacts={...original.sourceFacts!,birthdayInDays:4};vi.mocked(syncBirthdayActivationIfActive).mockClear();
 const seed=await storage.getSharedDocument('guest-moments');await storage.saveSharedDocument('guest-moments',{...(seed!.state as object),[key]:original},seed!.revision,'SYSTEM · Synthetic planning seed');
 const response=await POST(new Request('http://synthetic.invalid/api/guest-moments',{method:'POST',body:JSON.stringify({action:'DECIDE',key,fact:'Synthetic guest prefers quiet recognition',recommendation:'Quiet greeting',plan:'Meet at reception',owner:'Front Desk',readyBy:'2026-10-29T18:00:00-06:00',estimatedSpendMxn:0,work:[]})}));
 const result=await response.json();expect(response.status,JSON.stringify(result)).toBe(200);expect(result.record.decision.plan).toBe('Meet at reception');expect(syncBirthdayActivationIfActive).not.toHaveBeenCalled();
 auth.role='Reception';const fresh=await GET();expect(fresh.status).toBe(200);const state=(await fresh.json()).state;expect(state[key].decision).toMatchObject({plan:'Meet at reception',decidedBy:'Synthetic Owner',estimatedSpendMxn:0});expect(state[key].guestID).toBe(original.guestID);expect((await raw())[otherKey]).toEqual(unrelated);
});
it('denies old generic shared-state clients rather than restoring removed content',async()=>{
 const stale=await raw();await optOutGuestMomentRetention(key,user);const current=await storage.getSharedDocument('guest-moments');
 const response=await sharedPut(new Request('http://synthetic.local/api/shared/guest-moments',{method:'PUT',body:JSON.stringify({state:stale,expectedRevision:current!.revision})}),{params:Promise.resolve({scope:'guest-moments'})});
 expect(response.status).toBe(409);expect(await response.json()).toMatchObject({error:expect.stringContaining('server-owned')});cleared((await raw())[key]);
});
