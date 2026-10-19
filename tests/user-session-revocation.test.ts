import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import type {DatabaseSync} from "node:sqlite";
type Row=Record<string,unknown>;
const memory={users:[] as Row[],sessions:[] as Row[],failDelete:false,onPinPatch:null as null|(()=>Promise<void>),onSessionInsert:null as null|(()=>Promise<void>),calls:[] as {resource:string;method:string;filter:string|null}[]};
let directory:string;
beforeEach(()=>{
 vi.resetModules();directory=mkdtempSync(join(tmpdir(),"houseos-b2a-session-"));
 for(const key of ["SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY","HOUSEOS_REQUIRE_MANAGED_DB","VERCEL"])vi.stubEnv(key,"");
 vi.stubEnv("HOUSEOS_DB_PATH",join(directory,"synthetic.sqlite"));memory.users=[];memory.sessions=[];memory.failDelete=false;memory.onPinPatch=null;memory.onSessionInsert=null;memory.calls=[];
 vi.stubGlobal("fetch",vi.fn(async(url:string,init:RequestInit={})=>{
  const parsed=new URL(url);if(parsed.hostname!=="managed.synthetic.invalid")throw new Error("Test blocked non-synthetic network");
  const resource=parsed.pathname.split("/").at(-1)!,method=init.method||"GET",filters=parsed.searchParams;memory.calls.push({resource,method,filter:filters.get("user_id")});
  if(resource==='houseos_login_attempt')return Response.json({allowed:true});
  const matches=(row:Row)=>[...filters].every(([key,value])=>["select","limit","order"].includes(key)||value.startsWith("eq.")&&String(row[key])===value.slice(3)||value.startsWith("lte.")&&String(row[key])<=value.slice(4));
  const rows=resource==="houseos_users"?memory.users:memory.sessions;
  if(method==="GET")return Response.json(rows.filter(matches).map(row=>resource==="houseos_sessions"?{...row,user:memory.users.find(user=>user.id===row.user_id)}:row));
  if(method==="POST"){const body=JSON.parse(String(init.body));if(resource==='houseos_sessions'&&memory.onSessionInsert){const interleave=memory.onSessionInsert;memory.onSessionInsert=null;await interleave();}rows.push(body);return Response.json([body]);}
  if(method==="PATCH"){const body=JSON.parse(String(init.body)),selected=rows.filter(matches);if(body.pin_hash&&memory.onPinPatch){const interleave=memory.onPinPatch;memory.onPinPatch=null;await interleave();}selected.forEach(row=>Object.assign(row,body));return Response.json(selected);}
  if(method==="DELETE"){
   if(resource==="houseos_sessions"&&filters.has("user_id")&&memory.failDelete)return Response.json({message:"Synthetic session deletion failed"},{status:500});
   if(resource==="houseos_sessions")memory.sessions=rows.filter(row=>!matches(row));else memory.users=rows.filter(row=>!matches(row));return new Response(null,{status:204});
  }
  throw new Error("Unexpected synthetic request");
 }));
});
afterEach(()=>{const globalDb=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};globalDb.__houseOsDb?.close();delete globalDb.__houseOsDb;vi.unstubAllGlobals();vi.unstubAllEnvs();const target=resolve(directory);if(dirname(target)!==resolve(tmpdir())||!basename(target).startsWith("houseos-b2a-session-"))throw new Error("Unsafe synthetic cleanup target");rmSync(target,{recursive:true,force:true});});
async function fixture(mode:string){if(mode==="managed"){vi.stubEnv("SUPABASE_URL","https://managed.synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic_only");}const api=await import("@/server/house-store");const user=await api.createUser("Synthetic Staff","Reception","1234","41"),other=await api.createUser("Other Synthetic","Reception","4321","42"),first=await api.createSession(user.id),second=await api.createSession(user.id),unrelated=await api.createSession(other.id);return{api,user,other,first,second,unrelated};}
describe.each(["sqlite","managed"])("%s immutable-ID session revocation",mode=>{
 it('preserves the exact seven-day expiry boundary',async()=>{
  vi.useFakeTimers({toFake:['Date']});const issued=Date.parse('2026-10-14T12:00:00Z');vi.setSystemTime(issued);
  try{const {api,user,first}=await fixture(mode);expect(first.expiresAt.getTime()).toBe(issued+7*24*60*60*1000);vi.setSystemTime(first.expiresAt.getTime()-1);expect((await api.sessionUser(first.token))?.id).toBe(user.id);vi.setSystemTime(first.expiresAt.getTime());expect(await api.sessionUser(first.token)).toBeNull();}finally{vi.useRealTimers();}
 });
 it("suspends and deletes all sessions; reactivation cannot revive tokens",async()=>{const {api,user,first,second,unrelated}=await fixture(mode);expect(await api.sessionUser(first.token)).not.toBeNull();expect((await api.updateUserProfile(user.id,{active:false})).active).toBe(false);expect(await api.authenticateUser("41","1234")).toBeNull();expect(await api.sessionUser(first.token)).toBeNull();expect(await api.sessionUser(second.token)).toBeNull();expect(await api.sessionUser(unrelated.token)).not.toBeNull();await api.updateUserProfile(user.id,{active:true});expect(await api.sessionUser(first.token)).toBeNull();expect(await api.sessionUser(second.token)).toBeNull();expect(await api.authenticateUser("41","1234")).not.toBeNull();const fresh=await api.createSession(user.id);expect((await api.sessionUser(fresh.token))?.id).toBe(user.id);expect((await api.listAllUsers()).find(row=>row.id===user.id)?.userCode).toBe("41");});
 it("PIN reset revokes every old session and accepts only the new PIN",async()=>{const {api,user,first,second,unrelated}=await fixture(mode);await api.resetUserPin(user.id,"5678");expect(await api.sessionUser(first.token)).toBeNull();expect(await api.sessionUser(second.token)).toBeNull();expect(await api.sessionUser(unrelated.token)).not.toBeNull();expect(await api.authenticateUser("41","1234")).toBeNull();expect(await api.authenticateUser("41","1111")).toBeNull();expect((await api.authenticateUser("41","5678"))?.id).toBe(user.id);const fresh=await api.createSession(user.id);expect((await api.sessionUser(fresh.token))?.id).toBe(user.id);});
 it("primitive targets immutable Auth ID and preserves codes/other identities",async()=>{const {api,user,other,first,second,unrelated}=await fixture(mode);await api.revokeUserSessions(user.id);expect(await api.sessionUser(first.token)).toBeNull();expect(await api.sessionUser(second.token)).toBeNull();expect((await api.sessionUser(unrelated.token))?.id).toBe(other.id);expect((await api.listAllUsers()).map(row=>row.userCode).sort()).toEqual(["41","42"]);if(mode==="managed")expect(memory.calls.some(row=>row.method==="DELETE"&&row.filter===`eq.${user.id}`)).toBe(true);});
 it("retains the exact two-digit code/four-digit PIN boundary",async()=>{const {api}=await fixture(mode);for(const code of ["0","00","041","A1"])expect(await api.authenticateUser(code,"1234")).toBeNull();for(const pin of ["123","12345","abcd"])expect(await api.authenticateUser("41",pin)).toBeNull();await expect(api.createUser("Bad Synthetic","Reception","1234","00")).rejects.toThrow("01–99");});
 it("cannot issue a fresh session for suspended access",async()=>{const {api,user}=await fixture(mode);await api.updateUserProfile(user.id,{active:false});await expect(api.createSession(user.id)).rejects.toThrow('Active login access');});
 it('requires current verified credentials when a login overlaps a PIN reset',async()=>{const {api,user}=await fixture(mode),verified=(await api.authenticateUser('41','1234'))!;expect(JSON.stringify(verified)).not.toContain('pin_hash');await api.resetUserPin(user.id,'5678');await expect(api.createSession(user.id,verified)).rejects.toThrow('Credentials changed');const freshVerified=(await api.authenticateUser('41','5678'))!;const fresh=await api.createSession(user.id,freshVerified);expect((await api.sessionUser(fresh.token))?.id).toBe(user.id);});
 it('preserves existing opaque sessions until the immutable-ID revocation action',async()=>{const {api,user}=await fixture(mode),token=randomBytes(32).toString('base64url'),row={id:randomUUID(),token_hash:createHash('sha256').update(token).digest('hex'),user_id:user.id,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+3600000).toISOString()};if(mode==='managed')memory.sessions.push(row);else(globalThis as typeof globalThis&{__houseOsDb:DatabaseSync}).__houseOsDb.prepare('INSERT INTO sessions(id,token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?,?)').run(row.id,row.token_hash,row.user_id,row.expires_at,row.created_at);expect((await api.sessionUser(token))?.id).toBe(user.id);await api.resetUserPin(user.id,'5678');expect(await api.sessionUser(token)).toBeNull();});
});
describe('SQLite deletion failure ordering',()=>{
 it('keeps suspended access inactive, and blocks reactivation until historical sessions are deleted',async()=>{
  const {api,user,first}=await fixture('sqlite'),db=(globalThis as typeof globalThis&{__houseOsDb:DatabaseSync}).__houseOsDb;
  db.exec("CREATE TRIGGER synthetic_delete_failure BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'Synthetic session deletion failed'); END");
  await expect(api.updateUserProfile(user.id,{active:false})).rejects.toThrow('remains inactive');expect((await api.listAllUsers()).find(row=>row.id===user.id)?.active).toBe(false);expect(await api.sessionUser(first.token)).toBeNull();
  await expect(api.updateUserProfile(user.id,{active:true})).rejects.toThrow('deletion failed');expect((await api.listAllUsers()).find(row=>row.id===user.id)?.active).toBe(false);
  db.exec('DROP TRIGGER synthetic_delete_failure');await api.updateUserProfile(user.id,{active:true});expect(await api.sessionUser(first.token)).toBeNull();
 });
 it('leaves the PIN unchanged when session deletion fails',async()=>{
  const {api,user,first}=await fixture('sqlite'),db=(globalThis as typeof globalThis&{__houseOsDb:DatabaseSync}).__houseOsDb;
  db.exec("CREATE TRIGGER synthetic_delete_failure BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'Synthetic session deletion failed'); END");
  await expect(api.resetUserPin(user.id,'5678')).rejects.toThrow('deletion failed');expect(await api.authenticateUser('41','1234')).not.toBeNull();expect(await api.authenticateUser('41','5678')).toBeNull();expect(await api.sessionUser(first.token)).not.toBeNull();
 });
});
describe("managed failure ordering",()=>{
 it('invalidates a session issued after deletion but before the new PIN is written',async()=>{const {api,user}=await fixture('managed');let concurrentToken='';memory.onPinPatch=async()=>{concurrentToken=(await api.createSession(user.id)).token;expect((await api.sessionUser(concurrentToken))?.id).toBe(user.id);};await api.resetUserPin(user.id,'5678');expect(concurrentToken).not.toBe('');expect(await api.sessionUser(concurrentToken)).toBeNull();});
 it('fails closed when credentials change during session insertion',async()=>{const {api,user}=await fixture('managed'),verified=(await api.authenticateUser('41','1234'))!;memory.onSessionInsert=async()=>{await api.resetUserPin(user.id,'5678');};await expect(api.createSession(user.id,verified)).rejects.toThrow('credentials changed');expect(await api.authenticateUser('41','1234')).toBeNull();expect((await api.authenticateUser('41','5678'))?.id).toBe(user.id);});
 it("keeps active=false when session deletion fails; failed reactivation stays inactive",async()=>{const {api,user,first}=await fixture("managed");memory.failDelete=true;await expect(api.updateUserProfile(user.id,{active:false})).rejects.toThrow("remains inactive");expect(memory.users.find(row=>row.id===user.id)?.active).toBe(false);expect(await api.sessionUser(first.token)).toBeNull();await expect(api.updateUserProfile(user.id,{active:true})).rejects.toThrow("deletion failed");expect(memory.users.find(row=>row.id===user.id)?.active).toBe(false);memory.failDelete=false;await api.updateUserProfile(user.id,{active:true});expect(await api.sessionUser(first.token)).toBeNull();});
 it("does not change the PIN when revocation fails",async()=>{const {api,user,first}=await fixture("managed");memory.failDelete=true;await expect(api.resetUserPin(user.id,"5678")).rejects.toThrow("deletion failed");expect(await api.authenticateUser("41","1234")).not.toBeNull();expect(await api.authenticateUser("41","5678")).toBeNull();expect(await api.sessionUser(first.token)).not.toBeNull();});
});
