type JsonRow=Record<string,unknown>;
const row=(value:unknown):JsonRow|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRow:null;
const text=(value:unknown)=>typeof value==="string"?value.trim():"";

export function preserveCanonicalPeopleIdentity(currentValue:unknown,nextValue:unknown){
 const current=row(currentValue),next=row(nextValue);if(!next)return nextValue;
 const currentPeople=Array.isArray(current?.people)?current!.people.map(row).filter(Boolean) as JsonRow[]:[];
 if(!Array.isArray(next.people))return nextValue;
 const currentById=new Map<string,JsonRow>(currentPeople.map(person=>[text(person.id),person] as const).filter(([id])=>Boolean(id)));
 const people=next.people.map(value=>{
  const person=row(value);if(!person)return value;const id=text(person.id),existing=currentById.get(id);if(!existing)return person;
  const repaired={...person};
  if(!text(repaired.name)&&text(existing.name))repaired.name=existing.name;
  if(!text(repaired.userCode)&&text(existing.userCode))repaired.userCode=existing.userCode;
  return repaired;
 });
 const currentRetired=Array.isArray(current?.retiredUserCodes)?current!.retiredUserCodes.map(text).filter(Boolean):[];
 const nextRetired=Array.isArray(next.retiredUserCodes)?next.retiredUserCodes.map(text).filter(Boolean):[];
 return{...next,people,retiredUserCodes:[...new Set([...currentRetired,...nextRetired])]};
}
