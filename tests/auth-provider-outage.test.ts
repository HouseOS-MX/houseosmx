import {describe,expect,it,vi} from "vitest";

vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:vi.fn()}));
vi.mock("@/server/house-store",async()=>{const {ProviderUnavailableError}=await import("@/server/provider-errors");const unavailable=()=>{throw new ProviderUnavailableError({code:"SUPABASE_ORIGIN_UNAVAILABLE",message:"private origin response",status:522,requestId:"req-auth",durationMs:8000});};return{consumeLoginAttempt:unavailable,sessionUser:unavailable,countUsers:unavailable,listAllUsers:unavailable,authenticateUser:unavailable,authenticateSession:unavailable,createSession:unavailable};});

import {GET as status} from "@/app/api/auth/status/route";
import {POST as login} from "@/app/api/auth/login/route";

describe("authentication during provider outage",()=>{
  it("fails status closed with an explicit provider category",async()=>{const response=await status(),body=await response.json();expect(response.status).toBe(503);expect(body).toMatchObject({ok:false,code:"AUTH_PROVIDER_UNAVAILABLE",providerCode:"SUPABASE_ORIGIN_UNAVAILABLE",requestId:"req-auth"});expect(body.authenticated).not.toBe(true);});
  it("does not misreport an unavailable provider as an invalid PIN",async()=>{const response=await login(new Request("http://house.test/api/auth/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({userCode:"01",pin:"1234"})})),body=await response.json();expect(response.status).toBe(503);expect(body.code).toBe("AUTH_PROVIDER_UNAVAILABLE");expect(body.error).not.toContain("incorrect");});
});
