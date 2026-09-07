import type {RosterPerson,ToolFunction} from "@/domain/tools";
const functions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
const fields=new Set(["name","primaryFunction","functions","phone","email","availability","notes","active","capabilities"]);
export function updatePersonProfile(person:RosterPerson,input:unknown,canCertify:boolean):RosterPerson{
 if(!input||typeof input!=="object"||Array.isArray(input))throw new Error("A profile patch is required.");
 const patch=input as Record<string,unknown>;
 if(Object.keys(patch).some(key=>!fields.has(key)))throw new Error("Person identity, code and login binding cannot be edited in a profile.");
 const next={...person};
 for(const key of ["name","phone","email","availability","notes"] as const){if(patch[key]===undefined)continue;if(typeof patch[key]!=="string"||patch[key].length>4000)throw new Error(`Invalid ${key}.`);next[key]=patch[key].trim();}
 if(next.name.length<2)throw new Error("Person name is required.");
 if(patch.primaryFunction!==undefined){if(!functions.includes(patch.primaryFunction as ToolFunction))throw new Error("Invalid primary function.");next.primaryFunction=patch.primaryFunction as ToolFunction;}
 if(patch.functions!==undefined){if(!Array.isArray(patch.functions)||!patch.functions.every(value=>functions.includes(value)))throw new Error("Invalid eligible functions.");next.functions=[...new Set(patch.functions)];}
 if(!next.functions.includes(next.primaryFunction))next.functions=[next.primaryFunction,...next.functions];
 if(patch.active!==undefined){if(typeof patch.active!=="boolean")throw new Error("Invalid active status.");next.active=patch.active;}
 if(patch.capabilities!==undefined){if(!Array.isArray(patch.capabilities)||!patch.capabilities.every(value=>typeof value==="string"&&value.length<=100))throw new Error("Invalid capabilities.");const capabilities=[...new Set((patch.capabilities as string[]).map(value=>value.trim()).filter(Boolean))];if(JSON.stringify([...capabilities].sort())!==JSON.stringify([...(person.capabilities||[])].sort())&&!canCertify)throw new Error("TRAINING_CERTIFY permission is required to change capabilities.");next.capabilities=capabilities;}
 return next;
}
