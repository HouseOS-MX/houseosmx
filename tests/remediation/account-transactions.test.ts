import {afterAll,beforeAll,describe,expect,it} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";
import {administerUser} from "@/server/user-administration-command";
import {authenticateSession,commitUserCommand,userIdentitySnapshot} from "@/server/user-command-store";
import {listAllUsers,getSharedDocument,sessionUser} from "@/server/house-store";
const root=mkdtempSync(path.join(tmpdir(),"houseos-account-")),prior=process.env.HOUSEOS_DB_PATH;
beforeAll(()=>{process.env.HOUSEOS_DB_PATH=path.join(root,"test.sqlite");});
afterAll(()=>{const cache=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};cache.__houseOsDb?.close();delete cache.__houseOsDb;if(prior===undefined)delete process.env.HOUSEOS_DB_PATH;else process.env.HOUSEOS_DB_PATH=prior;rmSync(root,{recursive:true,force:true});});
let ownerId="",secondId="";
describe("real account transactions and session revocation",()=>{
 it("allows exactly one concurrent bootstrap with no orphan administrator",async()=>{
  const results=await Promise.allSettled([administerUser("BOOTSTRAP",null,{displayName:"Owner A",pin:"2468"}),administerUser("BOOTSTRAP",null,{displayName:"Owner B",pin:"2468"})]);
  expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);expect(await listAllUsers()).toHaveLength(1);
  ownerId=(await listAllUsers())[0].id;expect((await getSharedDocument("access"))?.revision).toBe(1);
 });
 it("commits created account and limited permissions together",async()=>{
  const created=await administerUser("CREATE",ownerId,{displayName:"Desk",role:"Reception",pin:"1357",userCode:"02",permissions:["FRONT_DESK_VIEW"],properties:["8335835769864192"]});secondId=created.user.id;
  expect(created.profile.permissions).not.toContain("USER_ADMIN");expect((await getSharedDocument("access"))?.state).toHaveProperty(`assignments.${secondId}`);
 });
 it("rejects a lower-privileged caller, including an empty command",async()=>{
  await expect(administerUser("UPDATE",secondId,{userId:ownerId,pin:"9999"})).rejects.toMatchObject({status:403});
  await expect(administerUser("UPDATE",secondId,{userId:ownerId})).rejects.toMatchObject({status:400});
 });
 it("a no-op active field still requires account authority before session revocation",async()=>{
  await expect(administerUser("UPDATE",secondId,{userId:secondId,active:true})).rejects.toMatchObject({status:403});
 });
 it("revokes existing sessions atomically with PIN and access changes",async()=>{
  const old=await authenticateSession("02","1357");expect(old).toBeTruthy();expect(await sessionUser(old!.session.token)).toBeTruthy();
  await administerUser("UPDATE",ownerId,{userId:secondId,pin:"5678"});expect(await sessionUser(old!.session.token)).toBeNull();expect(await authenticateSession("02","1357")).toBeNull();expect(await authenticateSession("02","5678")).toBeTruthy();
 });
 it("protects the last full administrator",async()=>{await expect(administerUser("UPDATE",ownerId,{userId:ownerId,permissions:["USER_VIEW"]})).rejects.toMatchObject({status:409});});
 it("rejects stale authorization snapshots without partial profile changes",async()=>{
  const users=await listAllUsers(),access=await getSharedDocument("access"),user=users.find(u=>u.id===secondId)!;
  await administerUser("UPDATE",ownerId,{userId:secondId,displayName:"New Desk"});
  await expect(commitUserCommand({mode:"UPDATE",actorId:ownerId,actorName:"Owner",expectedUsers:userIdentitySnapshot(users),expectedAccessRevision:access!.revision,expectedToolsRevision:0,user:{...user,role:"Owner"},assignment:{userId:secondId,permissions:"ALL",properties:"ALL",updatedAt:new Date().toISOString(),updatedBy:"Owner"}})).rejects.toThrow(/changed/);
  expect((await listAllUsers()).find(u=>u.id===secondId)?.role).toBe("Reception");
 });
 it("journal failure rolls back the user and access revision",async()=>{
  const before=await getSharedDocument("access"),count=(await listAllUsers()).length;
  const db=new DatabaseSync(path.join(root,"test.sqlite"));db.exec("CREATE TRIGGER fail_user_journal BEFORE INSERT ON houseos_operational_events WHEN NEW.event_type='USER_CREATE' BEGIN SELECT RAISE(ABORT,'injected journal failure'); END;");
  try{await expect(administerUser("CREATE",ownerId,{displayName:"Must Not Exist",role:"Reception",pin:"1357",userCode:"03"})).rejects.toThrow(/journal failure/);expect(await listAllUsers()).toHaveLength(count);expect((await getSharedDocument("access"))?.revision).toBe(before?.revision);}
  finally{db.exec("DROP TRIGGER fail_user_journal");db.close();}
 });
 it("two concurrent administrator demotions cannot remove both full administrators",async()=>{
  const other=await administerUser("CREATE",ownerId,{displayName:"Second Owner",role:"Owner",pin:"2468",userCode:"04",permissions:"ALL",properties:"ALL"});
  const outcomes=await Promise.allSettled([administerUser("UPDATE",ownerId,{userId:other.user.id,permissions:["USER_VIEW"]}),administerUser("UPDATE",other.user.id,{userId:ownerId,permissions:["USER_VIEW"]})]);
  expect(outcomes.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  const access=(await getSharedDocument("access"))!.state as {assignments:Record<string,{permissions:unknown}>};
  expect([ownerId,other.user.id].filter(id=>access.assignments[id].permissions==="ALL"||access.assignments[id].permissions==="ROLE_DEFAULT")).toHaveLength(1);
 });
});
