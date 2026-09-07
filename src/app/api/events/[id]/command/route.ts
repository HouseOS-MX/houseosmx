import {authorizeApi} from "@/server/api-authorization";
import {hasPermission} from "@/config/access/permissions";
import {getEventCommand} from "@/server/event-command";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
 const access=await authorizeApi(["EVENTS_VIEW"]);if(access.response)return access.response;
 const {id}=await params,command=await getEventCommand(id);
 if(!command||!hasPermission(access.profile,"TOOLS")&&command.event.status!=="PUBLISHED")return Response.json({error:"Published event not found."},{status:404});
 if(!hasPermission(access.profile,"TOOLS")){
  command.marketing=[];
  command.history=command.history.map(row=>({...row,payload:{}}));
  command.plan=command.plan?.status==="PUBLISHED"?{...command.plan,notes:"",contentCapture:[],performance:undefined}:null;
 }
 return Response.json({ok:true,...command},{headers:{"cache-control":"no-store"}});
}
