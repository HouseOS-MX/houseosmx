import type {ToolsState} from "@/domain/tools";
import type {PublishedRosterSnapshot} from "@/domain/types";

/** Published schedule rows are the source; viewing them never publishes again. */
export function publishedRosterView(tools:Partial<ToolsState>,sourceUpdatedAt?:string|null):PublishedRosterSnapshot|null{
 const rows=(tools.scheduleAssignments||[]).filter(row=>row.status==="PUBLISHED").sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.id.localeCompare(b.id));
 if(!rows.length)return null;
 const publishedAt=Object.values(tools.schedulePublications||{}).filter(row=>row.status==="PUBLISHED"&&row.publishedAt).map(row=>row.publishedAt!).sort().at(-1)||sourceUpdatedAt;
 if(!publishedAt||!Number.isFinite(Date.parse(publishedAt)))return null;
 return{weekStart:rows[0].date,publishedAt,assignments:rows.map(({status:_,...row})=>row)};
}
