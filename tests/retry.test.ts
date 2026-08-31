import {describe,expect,it} from "vitest";
import {withRetry} from "@/server/retry";

describe("resilient retry policy",()=>{
  it("retries transient failures and returns the eventual value",async()=>{let attempts=0;const value=await withRetry(async()=>{attempts+=1;if(attempts<3){const error=new Error("temporary") as Error&{status?:number};error.status=503;throw error;}return"ok";},{attempts:3,baseDelayMs:1,maxDelayMs:2});expect(value).toBe("ok");expect(attempts).toBe(3);});
  it("does not retry a permanent client error",async()=>{let attempts=0;await expect(withRetry(async()=>{attempts+=1;const error=new Error("bad request") as Error&{status?:number};error.status=400;throw error;},{attempts:3,baseDelayMs:1,maxDelayMs:2})).rejects.toThrow("bad request");expect(attempts).toBe(1);});
});
