export const programmingCheckKeys=["details","brief","owner","readiness","guest-impact"] as const;
export function programmingScope(date:string){return `frontdesk-programming-${date}`;}
export function isProgrammingScope(scope:string){
 const match=/^frontdesk-programming-(\d{4}-\d{2}-\d{2})$/.exec(scope);
 return Boolean(match&&Number.isFinite(Date.parse(match[1]))&&new Date(match[1]).toISOString().slice(0,10)===match[1]);
}
export function programmingWriteError(scope:string,before:unknown,next:unknown,events:unknown){
 if(!next||typeof next!=="object"||Array.isArray(next))return "Programming checks must be a boolean record.";
 const previous=before&&typeof before==="object"?before as Record<string,unknown>:{};
 const rows=Array.isArray(events)?events as Array<Record<string,unknown>>:[];
 const eligible=new Set(rows.filter(e=>e.date===scope.slice("frontdesk-programming-".length)&&e.status==="PUBLISHED"&&(e.type==="ACTIVITY"||e.type==="EVENT")).map(e=>e.id));
 const submitted=next as Record<string,unknown>;
 for(const key of new Set([...Object.keys(previous),...Object.keys(submitted)])){
  if(previous[key]===submitted[key])continue;
  const split=key.lastIndexOf(":"),eventId=key.slice(0,split),check=key.slice(split+1);
  if(split<1||!eligible.has(eventId)||!programmingCheckKeys.some(k=>k===check)||typeof submitted[key]!=="boolean")return "Only checks for a published activity or event on this operating date may be changed.";
 }
 return null;
}
