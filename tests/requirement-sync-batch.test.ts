import {it,expect} from "vitest";
import {syncRequirementKeys} from "@/server/requirement-sync-batch";
it("preserves same-key source order and result order with bounded independent writes",async()=>{
 let active=0,max=0;const order:string[]=[];
 const result=await syncRequirementKeys(["a1","b1","a2","c1","d1"],v=>v[0],async v=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));order.push(v);active--;return v},2);
 expect(result).toEqual(["a1","b1","a2","c1","d1"]);expect(order.indexOf("a1")).toBeLessThan(order.indexOf("a2"));expect(max).toBe(2);
});
it("drains in-flight writes and propagates failure without claiming completion",async()=>{
 let finished=false;await expect(syncRequirementKeys(["a","b","c"],v=>v,async v=>{if(v==="a"){await new Promise(r=>setTimeout(r,2));throw new Error("storage failed")}await new Promise(r=>setTimeout(r,10));finished=true;return v},2)).rejects.toThrow("storage failed");expect(finished).toBe(true);
});
