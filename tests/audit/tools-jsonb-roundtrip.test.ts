import {describe,it,expect} from "vitest";
import {authorizeToolsWrite} from "../../src/server/tools-write-policy";
import {withApapachoLivePolicy} from "../../src/config/properties/apapacho-live-policy";
import {rolePermissions,type AccessProfile} from "../../src/config/access/permissions";

const owner:AccessProfile={id:"owner",label:"Owner",mode:"ROLE",permissions:rolePermissions.Owner,properties:["8335835769864192"]};
function jsonb(value:unknown):unknown{
 if(Array.isArray(value))return value.map(jsonb);
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.length-b.length||a.localeCompare(b)).map(([key,item])=>[key,jsonb(item)]));
 return value;
}
describe("Tools edits after a Postgres commit receipt",()=>{
 const stored=withApapachoLivePolicy({calendarEvents:[{id:"event",status:"DRAFT",title:"Fictional event"}]});
 const receipt=jsonb(JSON.parse(JSON.stringify(stored))) as typeof stored;
 const current=withApapachoLivePolicy(receipt);
 it("allows event publication after unchanged policies return with reordered JSON keys",()=>{
  expect(authorizeToolsWrite(current,{...receipt,calendarEvents:[{id:"event",status:"PUBLISHED",title:"Fictional event"}]},owner)).toBeNull();
 });
 it("still rejects a real change to published policy content",()=>{
  const changed={...receipt,standards:receipt.standards!.map((row,index)=>index?row:{...row,intent:"Changed accepted intent"})};
  expect(authorizeToolsWrite(current,changed,owner)).toMatch(/immutable/);
 });
 it("still protects the order of accepted checklist steps",()=>{
  const changed={...receipt,checklists:receipt.checklists!.map((row,index)=>index?row:{...row,items:[...row.items].reverse()})};
  expect(authorizeToolsWrite(current,changed,owner)).toMatch(/immutable/);
 });
});
