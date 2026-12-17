import {describe,expect,it} from "vitest";
import {directorySearch,messageResults} from "@/domain/directory-search";
import type {MessageTemplate} from "@/domain/tools";

const a:MessageTemplate={id:"a",title:"Welcome",category:"Stay",channel:"EMAIL",language:"EN",trigger:"Arrival",audience:"Guests",body:"Your room",status:"PUBLISHED",requiresApproval:false};
const b:MessageTemplate={...a,id:"b",title:"Recepción",channel:"WHATSAPP",language:"ES",body:"Hola",status:"DRAFT"};
const filters={query:"",channel:"ALL",language:"ALL",status:"ALL"};
describe("Directory search and template preview",()=>{
  it("finds separate words in any order across visible fields",()=>{
    expect(directorySearch("  Lobby   habitacion ")("Habitación",["Lobby","Bar"])).toBe(true);
    expect(directorySearch("role edit")("USER_ROLE_EDIT")).toBe(true);
    expect(directorySearch("bar roof")("Bar",undefined)).toBe(false);
  });
  it.each([{channel:"WHATSAPP"},{language:"ES"},{query:"hola recepcion"},{status:"DRAFT"}])("never offers a stale copy or status target with %j",filter=>{
    const result=messageResults([a,b],"a",{...filters,...filter});
    expect(result.templates).toEqual([b]);expect(result.current).toBe(b);
  });
  it("keeps the selected visible template and makes no selection on an empty result",()=>{
    const rows=[a,b];
    expect(messageResults(rows,"b",filters).current).toBe(b);
    expect(messageResults(rows,"b",{...filters,language:"EN",status:"DRAFT"}).current).toBeUndefined();
    expect(rows.map(m=>m.id)).toEqual(["a","b"]);
  });
});
