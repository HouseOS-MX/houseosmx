/** Independent Requirement keys may persist concurrently; each key retains source order.
 * All started work settles before failure returns. No cached truth or detached writes. */
export async function syncRequirementKeys<T,R>(rows:readonly T[],key:(row:T)=>string,save:(row:T)=>Promise<R>,width=4):Promise<R[]>{
 const groups=new Map<string,{row:T;index:number}[]>();rows.forEach((row,index)=>{const id=key(row);const group=groups.get(id)||[];group.push({row,index});groups.set(id,group)});
 const jobs=[...groups.values()],results:R[]=[];let cursor=0;let failure:unknown;let failed=false;
 const worker=async()=>{while(!failed){const group=jobs[cursor++];if(!group)return;for(const {row,index} of group){try{results[index]=await save(row)}catch(error){failure=error;failed=true;return}}}};
 await Promise.all(Array.from({length:Math.min(Math.max(1,width),jobs.length)},worker));
 if(failed)throw failure;return results;
}
