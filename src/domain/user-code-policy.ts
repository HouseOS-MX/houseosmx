/** Auth holds the current credential. Person codes are historical snapshots. */
export const validAccessCode=(value:unknown):value is string=>typeof value==='string'&&/^[0-9]{2}$/.test(value)&&value!=='00';
export type CodePolicyInput={users:{userCode?:string|null}[];people:{userCode?:string}[];retiredUserCodes?:string[];recyclableUserCodes?:string[];pendingUserCodeReleases?:string[]};
export function availableUserCodes(input:CodePolicyInput){
 const current=new Set(input.users.map(user=>user.userCode).filter(validAccessCode));
 const historical=new Set([...current,...input.people.map(person=>person.userCode).filter(validAccessCode)]);
 const retired=new Set(input.retiredUserCodes||[]),recyclable=new Set(input.recyclableUserCodes||[]),pending=new Set(input.pendingUserCodeReleases||[]);
 if([...retired].some(code=>!validAccessCode(code))||[...recyclable].some(code=>!validAccessCode(code)||retired.has(code))||[...pending].some(code=>!validAccessCode(code)||retired.has(code)))throw new Error('Invalid or overlapping server code classifications. Reconciliation required.');
 return Array.from({length:99},(_,index)=>String(index+1).padStart(2,'0')).filter(code=>!current.has(code)&&!retired.has(code)&&!pending.has(code)&&(recyclable.has(code)||!historical.has(code)));
}
export function nextAvailableUserCode(input:CodePolicyInput){const code=availableUserCodes(input)[0];if(!code)throw new Error('No eligible House OS access codes remain.');return code;}
