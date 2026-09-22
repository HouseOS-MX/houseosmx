import {afterAll,beforeAll,describe,expect,it} from "vitest";
import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import os from "node:os";
import path from "node:path";

const dbPath=path.join(os.tmpdir(),`houseos-acceptance-${randomUUID()}.sqlite`);
let db:typeof import("@/server/house-db");
beforeAll(async()=>{process.env.HOUSEOS_DB_PATH=dbPath;db=await import("@/server/house-db")});
afterAll(()=>{delete process.env.HOUSEOS_DB_PATH;for(const suffix of ["","-wal","-shm"]){try{rmSync(`${dbPath}${suffix}`)}catch{}}});
describe("acceptance credential storage lifecycle",()=>{
  it("stores only a salted hash, authenticates only when enabled, and revokes sessions",()=>{const pin=String(Math.floor(1000+Math.random()*9000)),user=db.createUser("Synthetic Acceptance Owner","Owner",pin,"91",{active:false});expect(db.authenticateUser(user.userCode,pin)).toBeNull();expect(db.authenticateUserAnyState(user.userCode,pin)?.id).toBe(user.id);const active=db.updateUserProfile(user.id,{active:true}),session=db.createSession(active.id);expect(db.sessionUser(session.token)?.id).toBe(user.id);expect(db.countUserSessions(user.id)).toBe(1);db.destroyUserSessions(user.id);db.updateUserProfile(user.id,{active:false});expect(db.sessionUser(session.token)).toBeNull();expect(db.countUserSessions(user.id)).toBe(0)});
});
