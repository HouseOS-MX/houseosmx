/** Mirror the existing managed/SQLite read-only field transport in service
 * fixtures. No production fallback, initialization, revision or writes. */
export function projectSharedRead(document:any,fields:readonly string[]){
 if(!document)return null;
 const state=document.state||{};
 return {...document,state:Object.fromEntries(fields.map(field=>[field,field.split('.').reduce((value:any,key)=>value?.[key],state)??null]))};
}
