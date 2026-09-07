import {authorizeApi} from "@/server/api-authorization";
import {canonicalPersonForUser} from "@/server/person-model";
import {executeTask} from "@/server/task-execution-service";
import {TaskExecutionError,type TaskExecutionAction} from "@/domain/task-execution";
export const runtime="nodejs";export const dynamic="force-dynamic";
const actions=new Set(["START","ADD_EVIDENCE","SUBMIT","VERIFY","REJECT"]);
export async function POST(request:Request){
 const access=await authorizeApi(["SHIFT_EXECUTION","RESPONSIBLE_PERSON_SET","BED_READY_VERIFY","MAINTENANCE_VERIFY"]);if(access.response)return access.response;
 const body=await request.json().catch(()=>null);
 if(!body||typeof body!=="object"||Array.isArray(body)||typeof body.taskId!=="string"||!actions.has(body.action))return Response.json({ok:false,error:"taskId and a recognized task action are required."},{status:400});
 if(body.acceptanceCriteria!==undefined&&(!Array.isArray(body.acceptanceCriteria)||body.acceptanceCriteria.some((x:unknown)=>typeof x!=="string")))return Response.json({ok:false,error:"acceptanceCriteria must be an array of published criterion strings."},{status:400});
 try{
  const person=await canonicalPersonForUser(access.user.id);
  const result=await executeTask(body.taskId,{action:body.action as TaskExecutionAction,note:typeof body.note==="string"?body.note:undefined,acceptanceCriteria:body.acceptanceCriteria,evidenceId:typeof body.evidenceId==="string"?body.evidenceId:undefined},{id:access.user.id,name:access.user.displayName,personId:person?.id||null,profile:access.profile});
  return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,error:error instanceof TaskExecutionError?error.message:"Task action unavailable."},{status:error instanceof TaskExecutionError?error.status:503,headers:{"cache-control":"no-store"}});}
}
