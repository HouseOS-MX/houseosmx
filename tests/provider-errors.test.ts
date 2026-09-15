import {describe,expect,it} from "vitest";
import {ProviderUnavailableError,providerUnavailableResponse} from "@/server/provider-errors";

describe("provider failure API semantics",()=>{
  it("distinguishes provider outage from invalid credentials without exposing private data",async()=>{const error=new ProviderUnavailableError({code:"SUPABASE_TIMEOUT",message:"private upstream detail",status:504,requestId:"req-safe",durationMs:8000});const response=providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE"),body=await response.json();expect(response.status).toBe(503);expect(response.headers.get("retry-after")).toBe("10");expect(body).toMatchObject({ok:false,code:"AUTH_PROVIDER_UNAVAILABLE",providerCode:"SUPABASE_TIMEOUT",requestId:"req-safe"});expect(body.error).toContain("access was not granted");expect(JSON.stringify(body)).not.toContain("private upstream detail");});
  it("returns a canonical-storage category outside authentication",async()=>{const error=new ProviderUnavailableError({code:"SUPABASE_ORIGIN_UNAVAILABLE",message:"origin",status:522,requestId:"req-origin",durationMs:15});const response=providerUnavailableResponse(error),body=await response.json();expect(response.status).toBe(503);expect(body.code).toBe("SUPABASE_ORIGIN_UNAVAILABLE");expect(body.error).toContain("request was not completed");});
});
