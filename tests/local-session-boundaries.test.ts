import {afterAll,beforeAll,describe,expect,it,vi} from "vitest";
import {mkdtempSync,unlinkSync,existsSync,rmdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {authorizationSnapshot,type PreparedUserUpdate} from "@/server/user-update-types";
import type {DatabaseSync} from "node:sqlite";
const dir=mkdtempSync(join(tmpdir(),"houseos-hardening-session-")),file=join(dir,"synthetic.sqlite");
let store:typeof import("@/server/house-db");
beforeAll(async()=>{vi.stubEnv("HOUSEOS_DB_PATH",file);store=await import("@/server/house-db");});
afterAll(()=>{vi.useRealTimers();const runtime=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};runtime.__houseOsDb?.close();delete runtime.__houseOsDb;vi.unstubAllEnvs();for(const suffix of ["","-wal","-shm"])if(existsSync(file+suffix))unlinkSync(file+suffix);rmdirSync(dir);});
describe("actual isolated local authentication/session storage",()=>{
 it("does not authenticate an inactive partially provisioned user",()=>{const user=store.createUser("Synthetic Provisioning","Owner","1928","91",false);expect(user.active).toBe(false);expect(store.authenticateUser("91","1928")).toBeNull();store.updateUserProfile(user.id,{active:true});expect(store.authenticateUser("91","1928")?.id).toBe(user.id);});
 it("keeps valid, invalid-PIN, logout and fresh-login behavior distinct",()=>{const user=store.createUser("Synthetic Auth","Reception","2947","92");expect(store.authenticateUser("92","0000")).toBeNull();const session=store.createSession(user.id);expect(store.sessionUser(session.token)?.id).toBe(user.id);store.destroySession(session.token);expect(store.sessionUser(session.token)).toBeNull();expect(store.sessionUser(store.createSession(user.id).token)?.id).toBe(user.id);});
 it("fails closed for an inactive account and does not cache a prior active read",()=>{const user=store.createUser("Synthetic Suspended","Reception","8472","93"),session=store.createSession(user.id);expect(store.sessionUser(session.token)?.id).toBe(user.id);store.updateUserProfile(user.id,{active:false});expect(store.sessionUser(session.token)).toBeNull();});
 it("rejects expired sessions",()=>{const user=store.createUser("Synthetic Expired","Reception","6431","94"),session=store.createSession(user.id);vi.useFakeTimers();vi.setSystemTime(new Date(session.expiresAt.getTime()+1));expect(store.sessionUser(session.token)).toBeNull();vi.useRealTimers();});
});

describe("credential invalidation under actual local transactions",()=>{
 it("revokes existing sessions after a PIN reset and accepts only the new PIN",()=>{const user=store.createUser("Synthetic Reset","Reception","1256","95"),session=store.createSession(user.id);store.resetUserPin(user.id,"5689");expect(store.sessionUser(session.token)).toBeNull();expect(store.authenticateSession("95","1256")).toBeNull();const fresh=store.authenticateSession("95","5689");expect(fresh?.user.id).toBe(user.id);expect(store.sessionUser(fresh?.session.token)?.id).toBe(user.id);});
 it("does not resurrect an old session after suspension and reactivation",()=>{const user=store.createUser("Synthetic Reactivated","Reception","8347","96"),session=store.createSession(user.id);store.updateUserProfile(user.id,{active:false});store.updateUserProfile(user.id,{active:true});expect(store.sessionUser(session.token)).toBeNull();expect(store.authenticateSession("96","8347")?.user.id).toBe(user.id);});
 it("revokes sessions on a role change",()=>{const user=store.createUser("Synthetic Role Change","Owner","9247","97"),session=store.createSession(user.id);store.updateUserProfile(user.id,{role:"Reception"});expect(store.sessionUser(session.token)).toBeNull();expect(store.authenticateSession("97","9247")?.user.role).toBe("Reception");});
});

describe("actual local atomic account update",()=>{
 const command=(userId:string,role:string):PreparedUserUpdate=>({expectedUsers:authorizationSnapshot(store.listAllUsers()),accessRevision:store.getSharedDocument("access")?.revision||0,toolsRevision:store.getSharedDocument("tools")?.revision||0,actorId:userId,actorName:"Synthetic Administrator",userId,profile:{role},assignment:{permissions:"ROLE_DEFAULT",properties:"ALL"},audit:{id:"SYNTHETIC-ATOMIC-"+userId,occurredAt:new Date().toISOString(),actor:"Synthetic Administrator",action:"UPDATE_USER",scope:"users",target:userId,changedKeys:["role"],source:"HOUSE_OS",beforeRevision:null,afterRevision:null,note:"Synthetic local acceptance"}});
 it("commits one of two stale authorization snapshots and rejects the other without partial writes",()=>{
  const a=store.createUser("Synthetic Concurrent A","Owner","3621","98"),b=store.createUser("Synthetic Concurrent B","Owner","7328","99");
  const first=command(a.id,"Reception"),second=command(b.id,"Reception");
  store.commitUserUpdate(first);expect(()=>store.commitUserUpdate(second)).toThrow("changed");
  expect(store.listAllUsers().find(u=>u.id===a.id)?.role).toBe("Reception");expect(store.listAllUsers().find(u=>u.id===b.id)?.role).toBe("Owner");
  const entries=(store.getSharedDocument("audit-ledger")?.state as {entries:{id:string}[]}).entries;expect(entries.filter(e=>e.id===first.audit.id)).toHaveLength(1);expect(entries.some(e=>e.id===second.audit.id)).toBe(false);
 });
 it("rolls profile and assignment back when a required audit write fails",()=>{
  const b=store.listAllUsers().find(u=>u.userCode==="99")!,before=store.getSharedDocument("access"),failed=command(b.id,"Reception");
  const db=(globalThis as typeof globalThis&{__houseOsDb:DatabaseSync}).__houseOsDb;
  db.exec("CREATE TEMP TRIGGER synthetic_fail_audit BEFORE INSERT ON shared_documents WHEN NEW.scope='audit-ledger' BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;");
  try{expect(()=>store.commitUserUpdate(failed)).toThrow("synthetic audit failure");expect(store.listAllUsers().find(u=>u.id===b.id)?.role).toBe("Owner");expect(store.getSharedDocument("access")).toEqual(before);}finally{db.exec("DROP TRIGGER synthetic_fail_audit");}
 });
});
