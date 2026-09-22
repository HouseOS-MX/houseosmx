import type {DeliveryFailureKind,OperationalMessage} from "@/domain/operational-communications";
import {formatTeamsOperationalMessage} from "@/domain/operational-communications";

export type TransportDeliveryResult={ok:true;submissionStatus:"SENT"|"DELIVERED";externalMessageId?:string;statusCode?:number}|{ok:false;failureKind:DeliveryFailureKind;statusCode?:number};
export interface OperationalMessageTransport{name:"TEAMS_WORKFLOW";capabilities():{deliveryReceipt:boolean;structuredActions:boolean};send(message:OperationalMessage):Promise<TransportDeliveryResult>}
const allowedHost=(host:string)=>["logic.azure.com","powerautomate.com","api.powerplatform.com"].some(suffix=>host===suffix||host.endsWith(`.${suffix}`));
export class TeamsWorkflowTransport implements OperationalMessageTransport{
 readonly name="TEAMS_WORKFLOW" as const;
 capabilities(){return{deliveryReceipt:false,structuredActions:false}}
 async send(message:OperationalMessage):Promise<TransportDeliveryResult>{
  const configured=process.env.TEAMS_OPS_WEBHOOK_URL?.trim();if(!configured)return{ok:false,failureKind:"CONFIGURATION_MISSING"};
  let url:URL;try{url=new URL(configured)}catch{return{ok:false,failureKind:"CONFIGURATION_MISSING"}}if(url.protocol!=="https:"||!allowedHost(url.hostname))return{ok:false,failureKind:"CONFIGURATION_MISSING"};
  try{const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({audience:"OPS",correlationId:message.correlationId,message:formatTeamsOperationalMessage(message)}),signal:AbortSignal.timeout(8_000),cache:"no-store"});if(response.ok)return{ok:true,submissionStatus:"SENT",statusCode:response.status,externalMessageId:response.headers.get("x-ms-workflow-run-id")||undefined};if(response.status===401||response.status===403)return{ok:false,failureKind:"AUTHENTICATION_FAILURE",statusCode:response.status};if(response.status===408||response.status===429||response.status>=500)return{ok:false,failureKind:"TEMPORARY_PROVIDER_FAILURE",statusCode:response.status};return{ok:false,failureKind:"TRANSPORT_REJECTION",statusCode:response.status};}catch(error){return{ok:false,failureKind:error instanceof DOMException&&error.name==="TimeoutError"?"TIMEOUT":"TEMPORARY_PROVIDER_FAILURE"};}
 }
}
export class FakeOperationalMessageTransport implements OperationalMessageTransport{readonly name="TEAMS_WORKFLOW" as const;constructor(private readonly results:TransportDeliveryResult[]=[{ok:true,submissionStatus:"SENT",externalMessageId:"mock-submission"}]){}capabilities(){return{deliveryReceipt:false,structuredActions:false}}async send(){return this.results.shift()??{ok:true,submissionStatus:"SENT" as const,externalMessageId:"mock-submission"}}}
