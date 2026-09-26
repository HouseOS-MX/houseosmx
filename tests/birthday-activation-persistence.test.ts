import {beforeEach,afterEach,describe,it,expect,vi} from "vitest";
const h=vi.hoisted(()=>({moments:{} as Record<string,any>,requirements:[] as any[],tables:new Map<string,any[]>(),guest:{reservationID:"r1",guestID:"g1",guestName:"Synthetic birthday",birthdayDate:"2026-09-26",checkIn:"2026-09-22",checkOut:"2026-09-28",status:"checked_in"},sourceCurrent:true}));
vi.mock("../src/server/cloudbeds-sync",()=>({getCanonicalCloudbedsGuests:async()=>({data:{date:"2026-09-26",asOf:"2026-09-26T16:00:00Z",upcomingBirthdays:[h.guest]},sync:{freshness:h.sourceCurrent?"LIVE":"STALE",revision:1}})}));
vi.mock("../src/server/house-store",()=>({getSharedDocument:async()=>null,sessionUser:async()=>({id:"synthetic-owner",role:"OWNER"})}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("../src/server/access-control",()=>({userHasPermissionResolved:async()=>true,permissionDenied:()=>new Response(null,{status:403})}));
vi.mock("../src/server/cloudbeds-dob-snapshot",()=>({DOB_REFRESH_MS:600000}));
vi.mock("../src/server/guest-moment-store",()=>({readGuestMoments:async()=>({state:h.moments}),saveGuestMoment:async(r:any)=>{h.moments[r.key]=r;return{record:r};}}));
vi.mock("../src/server/binding-store",()=>({listAllRequirements:async()=>h.requirements,upsertRequirement:async(r:any)=>{const i=h.requirements.findIndex(x=>x.key===r.key);if(i<0)h.requirements.push(r);else h.requirements[i]=r;return r;}}));
import {planBirthdayActivation,applyBirthdayActivation,projectBirthdayRequirement,syncBirthdayActivationIfActive} from "../src/server/birthday-activation-three-s";
import {evaluateBirthdayActivation} from "../src/domain/birthday-activation";
import {GET} from "../src/app/api/system/three-s-birthday-activation/route";

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-26T16:00:00Z"));h.moments={};h.requirements=[];h.tables.clear();h.sourceCurrent=true;h.guest.birthdayDate="2026-09-26";
 vi.stubEnv("SUPABASE_URL","https://isolated.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","test-only-unused-key");
 vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit={})=>{
  const u=new URL(url),table=u.pathname.split("/").pop()!,rows=h.tables.get(table)||[];h.tables.set(table,rows);
  const matches=rows.filter(row=>[...u.searchParams].every(([k,v])=>!v.startsWith("eq.")||String(row[k])===v.slice(3)));
  if(init.method==="POST"){const body=JSON.parse(String(init.body)),i=rows.findIndex(r=>r.id===body.id);if(i<0)rows.push(body);else if(String((init.headers as any)?.Prefer).includes("merge-duplicates"))rows[i]={...rows[i],...body};return new Response("[]");}
  if(init.method==="PATCH"){for(const row of matches)Object.assign(row,JSON.parse(String(init.body)));return new Response("[]");}
  return new Response(JSON.stringify(matches));
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("Birthday storage environment resolution",()=>{
 it("authenticated GET with the URL alias returns a plan without bootstrap writes",async()=>{
  vi.stubEnv("SUPABASE_URL","");vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://isolated.invalid");
  const response=await GET(new Request("https://houseos.invalid/api/system/three-s-birthday-activation?format=json"));
  expect(response.status).toBe(200);expect(await response.json()).toMatchObject({mode:"DRY_RUN",activated:false,noGuestDobWrites:true,proposed:{standard:1,senseDevice:1}});
  expect(vi.mocked(fetch).mock.calls.every(([,init])=>(init?.method||"GET")==="GET")).toBe(true);
  expect(h.requirements).toHaveLength(0);expect(Object.keys(h.moments)).toHaveLength(0);expect([...h.tables.values()].flat()).toHaveLength(0);
 });
 it.each([
  ["primary URL and preferred credential"," https://primary.invalid/ ","https://fallback.invalid"," sb_secret_primary ","legacy-key","https://primary.invalid/rest/v1/","sb_secret_primary",false],
  ["fallback URL and legacy credential",""," https://fallback.invalid/ ",""," legacy-key ","https://fallback.invalid/rest/v1/","legacy-key",true],
 ])("uses normalized %s without dry-run writes",async(_label,url,fallback,key,legacy,expectedUrl,expectedKey,bearer)=>{
  vi.stubEnv("SUPABASE_URL",url as string);vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL",fallback as string);
  vi.stubEnv("SUPABASE_SECRET_KEY",key as string);vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY",legacy as string);
  const p=await planBirthdayActivation();
  expect(p.proposed).toMatchObject({standard:1,senseDevice:1,senseObservations:1,signals:1,auditEvents:1,requirementsCreate:1});
  expect(await syncBirthdayActivationIfActive()).toBeNull();
  for(const [request,init] of vi.mocked(fetch).mock.calls){
   expect(String(request).startsWith(expectedUrl as string)).toBe(true);
   expect(init?.method||"GET").toBe("GET");
   const headers=new Headers(init?.headers);expect(headers.get("apikey")).toBe(expectedKey);
   expect(headers.get("authorization")).toBe(bearer?`Bearer ${expectedKey}`:null);
  }
  expect(h.requirements).toHaveLength(0);expect(Object.keys(h.moments)).toHaveLength(0);
  expect([...h.tables.values()].flat()).toHaveLength(0);
 });
 it.each(["URL","credential"])("fails closed with no %s",async(missing)=>{
  if(missing==="URL"){vi.stubEnv("SUPABASE_URL","");vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","");}
  else{vi.stubEnv("SUPABASE_SECRET_KEY","");vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","");}
  await expect(planBirthdayActivation()).rejects.toThrow("Managed Birthday Activation storage is unavailable.");
  expect(fetch).not.toHaveBeenCalled();expect(await syncBirthdayActivationIfActive()).toBeNull();
 });
});
describe("Birthday Three-S persisted lifecycle",()=>{
 it("dry run has no writes and inactive refresh has no bootstrap side effect",async()=>{const p=await planBirthdayActivation();expect(p.proposed).toMatchObject({standard:1,senseDevice:1,senseObservations:1,signals:1,auditEvents:1,requirementsCreate:1});expect(h.requirements).toHaveLength(0);expect(Object.keys(h.moments)).toHaveLength(0);expect(await syncBirthdayActivationIfActive()).toBeNull();expect([...h.tables.values()].flat()).toHaveLength(0);});
 it("bootstrap and second evaluation preserve exactly one canonical chain",async()=>{const p=await planBirthdayActivation();await applyBirthdayActivation(p.reviewToken);const next=await planBirthdayActivation();expect(next.proposed).toEqual({standard:0,senseDevice:0,senseObservations:0,signals:0,auditEvents:0,requirementsCreate:0,requirementsUpdate:0,requirementsSupersede:0,guestMomentCreate:0,guestMomentUpdate:0});await applyBirthdayActivation();expect(h.requirements).toHaveLength(1);expect(h.tables.get("houseos_signals")).toHaveLength(1);expect(h.tables.get("houseos_sense_observations")).toHaveLength(1);expect(h.requirements[0]).toMatchObject({ownerFunction:"Front Desk",priority:"HIGH",policy:{standardId:"std-guest-birthday-activation",escalationPolicy:[{afterMinutes:0,level:"MANAGER",notify:["Management"]}]}});});
 it("does not create active work from stale source",async()=>{h.sourceCurrent=false;const p=await planBirthdayActivation();expect(p.proposed.requirementsCreate).toBe(0);expect(p.evaluations[0].state).toBe("INCOMPLETE");});
 it("changed source invalidates reviewed APPLY before any write",async()=>{const p=await planBirthdayActivation();h.sourceCurrent=false;await expect(applyBirthdayActivation(p.reviewToken)).rejects.toThrow(/changed/);expect(h.requirements).toHaveLength(0);expect([...h.tables.values()].flat()).toHaveLength(0);});
 it("canonical action evidence resolves the same Requirement",async()=>{await applyBirthdayActivation();const r=Object.values(h.moments)[0];r.status="PREFERS_NO_ATTENTION";r.completion={disposition:"PREFERS_NO_ATTENTION",completedAt:"2026-09-26T16:00:00Z",completedBy:"Owner",recognitionRecorded:true,preference:"NO_ATTENTION"};await applyBirthdayActivation();expect(h.requirements).toHaveLength(1);expect(h.requirements[0].status).toBe("VERIFIED");expect((await planBirthdayActivation()).proposed.requirementsUpdate).toBe(0);});
 it.each(["MISSED","LATE_DISCOVERY"])("%s terminalization is immediately idempotent",async(disposition)=>{
  h.guest.birthdayDate="2026-09-25";
  const known=disposition==="MISSED"?"2026-09-25T16:00:00Z":"2026-09-26T16:00:00Z";
  h.moments["r1:g1"]={key:"r1:g1",kind:"BIRTHDAY",...h.guest,operatingDate:"2026-09-25",createdAt:known,status:"OBSERVING",observations:[],personalizationRetention:"ALLOWED",sourceFacts:{source:"CLOUDBEDS",...h.guest,capturedAt:known,birthdayDiscovery:{guestIdentity:"g1",stayIdentity:"r1",birthdayDate:"2026-09-25",firstKnownAt:known,evidenceRef:"canonical:fixture",firstDiscoveryEstablished:true}}};
  expect((await planBirthdayActivation()).evaluations[0].state).toBe(disposition);
  await applyBirthdayActivation();const next=await planBirthdayActivation();
  expect(next.evaluations[0].state).toBe(disposition);
  expect(next.proposed.senseObservations).toBe(0);expect(next.proposed.auditEvents).toBe(0);expect(next.proposed.signals).toBe(0);expect(next.proposed.guestMomentUpdate).toBe(0);expect(h.requirements).toHaveLength(0);
 });
 it("late discovery supersedes stale work without successful verification",()=>{const e=evaluateBirthdayActivation({now:"2026-09-28T12:00:00Z",birthdayDate:"2026-09-26",guestIdentity:"g1",stayIdentity:"r1",sourceCurrent:true,stayConfirmed:true,available:false,planAuthorized:false,discovery:{guestIdentity:"g1",stayIdentity:"r1",birthdayDate:"2026-09-26",firstKnownAt:"2026-09-27T12:00:00Z",evidenceRef:"canonical:2",firstDiscoveryEstablished:true}});expect(projectBirthdayRequirement(e,"2026-09-28T12:00:00Z")).toBeNull();const active=projectBirthdayRequirement({...e,requirement:"ACTIVE",priority:"HIGH"},"2026-09-26T12:00:00Z")!;const terminal=projectBirthdayRequirement(e,"2026-09-28T12:00:00Z",active)!;expect(terminal).toMatchObject({status:"SUPERSEDED"});expect(terminal.verification).toBeUndefined();expect(terminal.satisfiedAt).toBeUndefined();});
});
