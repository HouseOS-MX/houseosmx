type JsonRow=Record<string,unknown>;
type IdentityGuardOptions={reservedUserCodes?:string[]};
const row=(value:unknown):JsonRow|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRow:null;
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const validCode=(value:string)=>/^\d{2}$/.test(value)&&value!=="00";

export function preserveCanonicalPeopleIdentity(currentValue:unknown,nextValue:unknown,_options:IdentityGuardOptions={}){
 const current=row(currentValue),next=row(nextValue);if(!next)return nextValue;
 const currentPeople=Array.isArray(current?.people)?current!.people.map(row).filter(Boolean) as JsonRow[]:[];
 if(!Array.isArray(next.people))return nextValue;
 const currentById=new Map<string,JsonRow>(currentPeople.map(person=>[text(person.id),person] as const).filter(([id])=>Boolean(id)));
 const currentRetired=Array.isArray(current?.retiredUserCodes)?current!.retiredUserCodes.map(text).filter(Boolean):[];
 const retired=[...currentRetired];
 const people=next.people.map(value=>{
  const person=row(value);if(!person)return value;
  const id=text(person.id);if(!id)return person;
  const existing=currentById.get(id),repaired={...person};
  if(existing&&!text(repaired.name)&&text(existing.name))repaired.name=existing.name;
  const establishedCode=existing?text(existing.userCode):"";
  if(existing?.authUserId!==undefined)repaired.authUserId=existing.authUserId;else delete repaired.authUserId;
  if(validCode(establishedCode))repaired.userCode=establishedCode;else delete repaired.userCode;
  return repaired;
 });
 const result:JsonRow={...next,people,retiredUserCodes:retired};
 if(current?.recyclableUserCodes!==undefined)result.recyclableUserCodes=current.recyclableUserCodes;else delete result.recyclableUserCodes;
 if(current?.pendingUserCodeReleases!==undefined)result.pendingUserCodeReleases=current.pendingUserCodeReleases;else delete result.pendingUserCodeReleases;
 return result;
}
