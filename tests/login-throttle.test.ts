import {afterAll,afterEach,beforeAll,describe,expect,it,vi} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {loginBucketKeys,loginSource,LOGIN_WINDOW_MS} from "@/server/login-throttle";
import * as db from "@/server/house-db";
const directory=mkdtempSync(join(tmpdir(),"houseos-four-gate-login-"));
beforeAll(()=>{vi.stubEnv("HOUSEOS_DB_PATH",join(directory,"synthetic.sqlite"));});
afterAll(()=>{const g=globalThis as typeof globalThis&{__houseOsDb?:{close():void}};g.__houseOsDb?.close();delete g.__houseOsDb;vi.unstubAllEnvs();rmSync(directory,{recursive:true,force:true});});
afterEach(()=>vi.restoreAllMocks());
const keys=(source:string,code="01")=>loginBucketKeys(source,code,"SYNTHETIC-TEST-ONLY");
const consume=(source:string,code="01")=>{const k=keys(source,code);return db.consumeLoginAttempt(k.sourceKey,k.pairKey);};
describe("PIN request budget lifecycle",()=>{
 it("permits five attempts, then rejects even a correct guess before verification",()=>{for(let i=0;i<5;i++)expect(consume("threshold").allowed).toBe(true);expect(consume("threshold")).toMatchObject({allowed:false});});
 it("denial does not extend cooldown and recovery resets the budget",()=>{let now=Date.now();vi.spyOn(Date,"now").mockImplementation(()=>now);for(let i=0;i<5;i++)consume("cooldown");expect(consume("cooldown").retryAfterSeconds).toBe(900);now+=600000;expect(consume("cooldown").retryAfterSeconds).toBe(300);now+=300000;expect(consume("cooldown").allowed).toBe(true);});
 it("does not let one remote source lock out that account everywhere",()=>{for(let i=0;i<5;i++)consume("attacker");expect(consume("attacker").allowed).toBe(false);expect(consume("legitimate-other-network").allowed).toBe(true);});
 it("limits account spraying at the source to thirty attempts",()=>{for(let i=0;i<30;i++)expect(consume("spray",String(i).padStart(2,"0")).allowed).toBe(true);expect(consume("spray","77").allowed).toBe(false);});
 it("shares the budget across concurrent readers",async()=>{const outcomes=await Promise.all(Array.from({length:20},async()=>consume("parallel")));expect(outcomes.filter(x=>x.allowed)).toHaveLength(5);});
 it("normal authentication works after cooldown",()=>{let now=Date.now();vi.spyOn(Date,"now").mockImplementation(()=>now);const user=db.createUser("Synthetic Gate Owner","Owner","4821","91");for(let i=0;i<5;i++){expect(consume("recovery","91").allowed).toBe(true);expect(db.authenticateSession("91","0000")).toBeNull();}expect(consume("recovery","91").allowed).toBe(false);now+=LOGIN_WINDOW_MS;expect(consume("recovery","91").allowed).toBe(true);expect(db.authenticateSession("91","4821")?.user.id).toBe(user.id);});
 it("stores only keyed identifiers, not address, code or PIN",()=>{const k=keys("192.0.2.18");expect(k.sourceKey).toMatch(/^[a-f0-9]{64}$/);expect(k.pairKey).not.toBe(k.sourceKey);expect(JSON.stringify(k)).not.toContain("192.0.2.18");});
});
describe("trusted source isolation",()=>{
 afterEach(()=>{vi.stubEnv("VERCEL","");vi.stubEnv("HOUSEOS_REQUIRE_MANAGED_DB","");});
 it("rejects missing Vercel identity instead of creating a globally shared limiter",()=>{vi.stubEnv("VERCEL","1");expect(()=>loginSource(new Request("https://synthetic.invalid",{headers:{"x-forwarded-for":"192.0.2.1"}}))).toThrow();});
 it("rejects ambiguous or malformed trusted headers",()=>{vi.stubEnv("VERCEL","1");for(const h of ["192.0.2.1, 192.0.2.2","unknown"])expect(()=>loginSource(new Request("https://synthetic.invalid",{headers:{"x-vercel-forwarded-for":h}}))).toThrow();});
 it("canonicalizes IPv6 /64 and mapped IPv4 sources",()=>{vi.stubEnv("VERCEL","1");const source=(address:string)=>loginSource(new Request("https://synthetic.invalid",{headers:{"x-vercel-forwarded-for":address}}));expect(source("2001:db8::1")).toBe(source("2001:0db8:0000:0000::abcd"));expect(source("::ffff:192.0.2.1")).toBe(source("192.0.2.1"));});
 it("ignores spoofed forwarded headers on local development",()=>{vi.stubEnv("VERCEL","");expect(loginSource(new Request("http://localhost",{headers:{"x-vercel-forwarded-for":"192.0.2.5"}}))).toBe("local");});
});
