import {authorizeApi} from "@/server/api-authorization";
import {mexicoOperatingDate} from "@/server/daily-house-brief-snapshot";
import {readPublishedDailyBrief} from "@/server/published-daily-house-brief";
import {briefPublicationWindowOpen} from "@/server/morning-cycle";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){
 const auth=await authorizeApi(["DAILY_BRIEFING"]);if(auth.response)return auth.response;
 const date=new URL(request.url).searchParams.get("date")||"";
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+"T12:00:00Z"))||new Date(date+"T12:00:00Z").toISOString().slice(0,10)!==date)return Response.json({ok:false,error:"A valid operating date is required."},{status:400});
 const brief=await readPublishedDailyBrief(date),today=mexicoOperatingDate();
 const reason=brief?null:date>today||date===today&&!briefPublicationWindowOpen()?"WINDOW_PENDING":date<today?"HISTORICAL_BRIEF_UNAVAILABLE":"REQUIRED_SOURCES_OR_PUBLICATION_PENDING";
 const message=brief?null:reason==="WINDOW_PENDING"?"Publication can begin at 07:05 Mexico City, after fresh guest and room sources are ready.":reason==="HISTORICAL_BRIEF_UNAVAILABLE"?"No published brief was retained for this date. Today's information cannot reconstruct it.":"The morning process has not produced a ready brief. It requires fresh guest and room sources from after 07:00 and readable operating records. Missing or stale sources keep publication blocked; use the available House Overview and Integration health while this is resolved.";
 return Response.json({ok:true,brief,reason,message},{headers:{"cache-control":"no-store"}});
}
