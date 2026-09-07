import {manualReadinessWriteError} from "@/domain/manual-readiness-boundary";
import {frontDeskProgrammingScope,programmingChecksWriteError} from "@/domain/frontdesk-programming";
/** Generic snapshot transport must never become a second command API. */
export const serverOwnedHouseFields=new Set(["tasks","guestCases","handovers","developmentTaskArchive","auditTrail","publishedRoster"]);
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

export function sharedWriteBoundaryError(scope:string,before:unknown,after:unknown):string|null{
 if(frontDeskProgrammingScope.test(scope))return programmingChecksWriteError(after);
 const previous=object(before),submitted=object(after);
 const canonicalScopes:Record<string,string>={access:"/api/auth/users",control:"/api/control/queue","guest-moments":"/api/guest-moments"};
 const path=canonicalScopes[scope]||(/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(scope)?"/api/housekeeping/work":/^frontdesk-late-checkout-\d{4}-\d{2}-\d{2}$/.test(scope)?"/api/front-desk/late-checkout":null);
 if(path&&!equal(previous,submitted))return `This state is server-owned. Use the canonical ${path} action path; metadata, evidence, actor identity and deletions are protected as well as status.`;
 if(scope==="house"){
  const readinessError=manualReadinessWriteError(before,after);if(readinessError)return readinessError;
  for(const field of serverOwnedHouseFields){
   if(field==="auditTrail")continue; // Ignore UI activity notes; only server audit is authoritative.
   // Omission is a partial update, never deletion. Initial empty collections are harmless.
   if(field in submitted&&!equal(previous[field]??[],submitted[field]??[]))return `House field ${field} is server-owned. Use its canonical action API; generic snapshots cannot rewrite operational history or verification.`;
  }
 }
 return null;
}
