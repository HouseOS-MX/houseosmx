type JsonRow=Record<string,unknown>;
type IdentityGuardOptions={reservedUserCodes?:string[]};
const row=(value:unknown):JsonRow|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRow:null;
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const validCode=(value:string)=>/^\d{2}$/.test(value)&&value!=="00";
const nextPermanentCode=(used:Set<string>)=>{const values=[...used].filter(validCode).map(Number).filter(value=>value>0&&value<=99);const next=(values.length?Math.max(...values):0)+1;if(next>99)throw new Error("No House OS user codes remain.");return String(next).padStart(2,"0")};

export function preserveCanonicalPeopleIdentity(currentValue:unknown,nextValue:unknown,options:IdentityGuardOptions={}){
 const current=row(currentValue),next=row(nextValue);if(!next)return nextValue;
 const currentPeople=Array.isArray(current?.people)?current!.people.map(row).filter(Boolean) as JsonRow[]:[];
 if(!Array.isArray(next.people))return nextValue;
 const currentById=new Map<string,JsonRow>(currentPeople.map(person=>[text(person.id),person] as const).filter(([id])=>Boolean(id)));
 const currentRetired=Array.isArray(current?.retiredUserCodes)?current!.retiredUserCodes.map(text).filter(Boolean):[];
 const nextRetired=Array.isArray(next.retiredUserCodes)?next.retiredUserCodes.map(text).filter(Boolean):[];
 const retired=[...new Set([...currentRetired,...nextRetired])];
 const used=new Set<string>([...(options.reservedUserCodes||[]).map(text).filter(validCode),...retired.filter(validCode)]);
 for(const person of currentPeople){const code=text(person.userCode);if(validCode(code))used.add(code)}
 const people=next.people.map(value=>{
  const person=row(value);if(!person)return value;
  const id=text(person.id);if(!id)return person;
  const existing=currentById.get(id),repaired={...person};
  if(existing&&!text(repaired.name)&&text(existing.name))repaired.name=existing.name;
  const establishedCode=existing?text(existing.userCode):"";
  if(validCode(establishedCode)){repaired.userCode=establishedCode;return repaired}
  const assigned=nextPermanentCode(used);used.add(assigned);repaired.userCode=assigned;return repaired;
 });
 return{...next,people,retiredUserCodes:retired};
}
