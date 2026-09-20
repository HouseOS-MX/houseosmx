import {generateRecurringActivities,mexicoCityClock} from "@/domain/activity-recurrence";
import type {ToolsState} from "@/domain/tools";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

export async function refreshRecurringActivityHorizon(actor="SYSTEM · Recurring Activities"){
  const clock=mexicoCityClock();
  for(let attempt=0;attempt<4;attempt++){
    const document=await getSharedDocument("tools");
    if(!document)return{ok:true,created:0,updated:0,archived:0,series:0,generatedThrough:null};
    let state=document.state as ToolsState;
    const rows=state.activityRecurrenceSeries||[];
    let created=0,updated=0,archived=0;
    for(const row of rows){const result=generateRecurringActivities(state,row.id,clock);state=result.state;created+=result.created;updated+=result.updated;archived+=result.archived;}
    if(!rows.length)return{ok:true,created,updated,archived,series:0,generatedThrough:null};
    const saved=await saveSharedDocument("tools",state,document.revision,actor);
    if(saved.ok)return{ok:true,created,updated,archived,series:rows.length,generatedThrough:state.activityRecurrenceSeries?.map(row=>row.generatedThrough).sort().at(-1)||null};
  }
  throw new Error("Recurring Activity generation conflicted repeatedly; no recurrence changes were saved.");
}
