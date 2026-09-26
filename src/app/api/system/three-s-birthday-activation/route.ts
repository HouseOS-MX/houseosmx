import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {applyBirthdayActivation,planBirthdayActivation} from "@/server/birthday-activation-three-s";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const escape=(value:unknown)=>String(value??"Unknown").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]!));
const headers={"cache-control":"no-store"};
async function actor(){return sessionUser((await cookies()).get("houseos_session")?.value);}
export async function GET(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401,headers});
 if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");
 try{
  const p=await planBirthdayActivation();
  const publicPlan={mode:p.mode,date:p.date,source:p.source,activated:p.activated,counts:p.counts,evaluations:p.evaluations,proposed:p.proposed,reviewToken:p.reviewToken,noGuestDobWrites:true};
  if(new URL(request.url).searchParams.get("format")==="json")return Response.json(publicPlan,{headers});
  const canApply=await userHasPermissionResolved(user,"SYSTEM_CONFIG_EDIT");
  return new Response(`<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Birthday Activation review</title><style>body{font:16px system-ui;max-width:1100px;margin:32px auto;padding:0 20px}table{border-collapse:collapse;width:100%}td,th{padding:12px;border-bottom:1px solid #ddd;text-align:left;overflow-wrap:anywhere}pre{white-space:pre-wrap}button{padding:12px;margin-top:20px}.scroll{overflow:auto}</style></head><body><h1>Birthday Activation · Three-S Phase 7</h1><p><strong>READ-ONLY DRY RUN</strong> · Bootstrap has not been applied by this read.</p><p>Calendar date: ${escape(p.date)} · America/Mexico_City · source ${escape(p.source.freshness)} at ${escape(p.source.observedAt)}.</p><p>Front Desk owns the response. HIGH escalates internally to Management. No automatic spend or messages.</p><div class="scroll"><table><thead><tr><th>Occurrence</th><th>State / audit</th><th>Why</th><th>Requirement</th><th>Deadline</th></tr></thead><tbody>${p.evaluations.map(e=>`<tr><td>${escape(e.occurrence||"Unresolved identity")}<br>${escape(e.birthdayDate)}</td><td>${escape(e.state)}<br>${escape(e.audit)}</td><td>${escape(e.reason)}</td><td>${escape(e.requirement)} · ${escape(e.priority||"—")}</td><td>${escape(e.deadline)}</td></tr>`).join("")}</tbody></table></div><h2>Separate disposition counts</h2><pre>${escape(JSON.stringify(p.counts,null,2))}</pre><h2>Exact proposed writes</h2><pre>${escape(JSON.stringify(p.proposed,null,2))}</pre><p>Late discovery is historical, non-actionable and INCOMPLETE. It is neither successful delivery nor a Front Desk execution failure.</p>${canApply?`<form method="post"><input type="hidden" name="mode" value="APPLY"><input type="hidden" name="reviewToken" value="${escape(p.reviewToken)}"><button>Apply deterministic Birthday Activation Three-S bootstrap</button></form>`:""}</body></html>`,{headers:{...headers,"content-type":"text/html; charset=utf-8"}});
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Birthday Activation read unavailable."},{status:503,headers});}
}
export async function POST(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401,headers});
 if(!await userHasPermissionResolved(user,"SYSTEM_CONFIG_EDIT"))return permissionDenied("SYSTEM_CONFIG_EDIT");
 if(request.headers.get("origin")&&request.headers.get("origin")!==new URL(request.url).origin)return Response.json({error:"Same-origin request required."},{status:403,headers});
 const body=request.headers.get("content-type")?.includes("application/x-www-form-urlencoded")?Object.fromEntries(await request.formData()):await request.json().catch(()=>null);
 if(body?.mode!=="APPLY"||typeof body.reviewToken!=="string")return Response.json({error:"An explicit APPLY and reviewed dry-run token are required."},{status:400,headers});
 try{return Response.json({ok:true,...await applyBirthdayActivation(body.reviewToken)},{headers});}catch(error){return Response.json({error:error instanceof Error?error.message:"Birthday Activation apply failed."},{status:409,headers});}
}
