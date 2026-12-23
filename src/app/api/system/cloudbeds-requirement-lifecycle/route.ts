import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {sessionUser} from "@/server/house-store";
import {reconcileCloudbedsRequirementLifecycle} from "@/server/cloudbeds-requirement-lifecycle";

export const runtime="nodejs";export const dynamic="force-dynamic";
const COOKIE="houseos_session";

type Result=Awaited<ReturnType<typeof reconcileCloudbedsRequirementLifecycle>>;
const summary=(result:Result)=>({
 mode:result.mode,
 applied:result.applied,
 safe:result.plan.safe,
 reason:result.plan.reason,
 activeCloudbeds:result.plan.activeCloudbeds,
 eligibleOperational:result.plan.eligibleOperational,
 currentCandidates:result.plan.currentCandidates,
 proposedClosures:result.plan.proposedClosures.length,
 retainedOpen:result.plan.retainedOpen.length,
 blocked:result.plan.blocked.length,
 excludedOtherCloudbeds:result.plan.excludedOtherCloudbeds.length,
 evidence:result.plan.evidence,
});

const escapeHtml=(value:unknown)=>String(value).replace(/[&<>"']/g,character=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]!));
const reviewPage=(result:Result,canApply:boolean)=>{const data=summary(result);return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Cloudbeds Requirement lifecycle</title><style>body{font:16px system-ui;max-width:760px;margin:40px auto;padding:0 20px;color:#171717}dl{display:grid;grid-template-columns:1fr 1fr;gap:8px 20px}dt{font-weight:600}dd{margin:0;text-align:right}button{margin-top:24px;padding:12px 18px;font:inherit;font-weight:700}code{overflow-wrap:anywhere}.safe{color:#39815e}.blocked{color:#8b4639}</style></head><body><h1>Cloudbeds Requirement lifecycle</h1><p class="${data.safe?"safe":"blocked"}"><strong>${data.safe?"SAFE DRY RUN":"BLOCKED"}</strong> · ${escapeHtml(data.reason)}</p><dl>${Object.entries(data).filter(([key])=>!["mode","safe","reason","evidence"].includes(key)).map(([key,value])=>`<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`).join("")}</dl><h2>Authoritative refresh evidence</h2><pre>${escapeHtml(JSON.stringify(data.evidence,null,2))}</pre>${canApply&&data.safe?'<form method="post"><input type="hidden" name="mode" value="APPLY"><button type="submit">Apply deterministic terminalization</button></form>':""}</body></html>`};

async function authenticatedUser(){return sessionUser((await cookies()).get(COOKIE)?.value)}

export async function GET(){
 const user=await authenticatedUser();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"SYSTEM_MEMORY"))return permissionDenied("SYSTEM_MEMORY");
 try{const result=await reconcileCloudbedsRequirementLifecycle("DRY_RUN",`${user.displayName} · Cloudbeds requirement lifecycle`),canApply=await userHasPermissionResolved(user,"SYSTEM_CONFIG_EDIT");return new Response(reviewPage(result,canApply),{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}})}catch(error){const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailable;return Response.json({ok:false,error:error instanceof Error?error.message:"Cloudbeds Requirement lifecycle reconciliation failed."},{status:503,headers:{"cache-control":"no-store"}})}
}

async function postHandler(request:Request){
 const user=await authenticatedUser();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 const contentType=request.headers.get("content-type")||"",body=contentType.includes("application/x-www-form-urlencoded")?Object.fromEntries(await request.formData()):await request.json().catch(()=>({})) as {mode?:string};const mode=body.mode==="APPLY"?"APPLY":"DRY_RUN";
 const permission=mode==="APPLY"?"SYSTEM_CONFIG_EDIT":"SYSTEM_MEMORY";if(!await userHasPermissionResolved(user,permission))return permissionDenied(permission);
 try{const result=await reconcileCloudbedsRequirementLifecycle(mode,`${user.displayName} · Cloudbeds requirement lifecycle`);return Response.json({ok:true,...summary(result)},{headers:{"cache-control":"no-store"}})}catch(error){const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailable;return Response.json({ok:false,error:error instanceof Error?error.message:"Cloudbeds Requirement lifecycle reconciliation failed."},{status:503,headers:{"cache-control":"no-store"}})}
}

export const POST=withHumanAttribution(postHandler);
