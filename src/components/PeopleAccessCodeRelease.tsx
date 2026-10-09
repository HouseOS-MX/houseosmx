"use client";

export function PeopleAccessCodeRelease({currentCode,lastCode,pending,certified,inactive,canRelease,busy,onRelease}:{currentCode:string;lastCode?:string;pending:boolean;certified:boolean;inactive:boolean;canRelease:boolean;busy:boolean;onRelease:()=>void}){
 const code=currentCode||lastCode;
 return <>
  {pending&&<><p className="policy" role="status"><b>RELEASE INCOMPLETE · RECONCILIATION REQUIRED</b></p><p className="policy">The login is suspended and the code is quarantined. Complete release before this code can be reused.</p></>}
  {canRelease&&code&&(pending||inactive&&(currentCode||!certified))&&<button className="btn" disabled={busy||!inactive} onClick={onRelease}>{pending||!currentCode?`Complete release for USER ${code}`:`RELEASE USER ${code} FOR REUSE`}</button>}
  {!pending&&!currentCode&&certified&&<p className="policy">CODE RELEASED FOR REUSE · former code {lastCode}. No current access code. Permanent identity and suspended login retained.</p>}
 </>;
}
