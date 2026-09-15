import {createHmac,timingSafeEqual} from "node:crypto";
import {formatManagementAlert,type ManagementAlertCandidate} from "@/domain/management-alert";

export type WhatsappRecipient={id:string;name:string;phone:string};
type WhatsappSendResult={messageId:string;recipientId:string};

const required=(name:string)=>{const value=process.env[name]?.trim();if(!value)throw new Error(`${name} is not configured.`);return value};
const graphVersion=()=>required("WHATSAPP_GRAPH_API_VERSION");
const e164=(value:string)=>/^\+[1-9]\d{7,14}$/.test(value);

export function whatsappConfigurationStatus(){
  const names=["WHATSAPP_GRAPH_API_VERSION","WHATSAPP_PHONE_NUMBER_ID","WHATSAPP_ACCESS_TOKEN","WHATSAPP_APP_SECRET","WHATSAPP_WEBHOOK_VERIFY_TOKEN","WHATSAPP_MANAGEMENT_RECIPIENTS_JSON","WHATSAPP_TEMPLATE_NAME"] as const;
  return{mode:"INDIVIDUAL_FANOUT" as const,configured:Object.fromEntries(names.map(name=>[name,Boolean(process.env[name]?.trim())])),templateLanguage:process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim()||"es_MX",sessionTextEnabled:process.env.WHATSAPP_ALLOW_SESSION_TEXT==="true"};
}

export function managementRecipients():WhatsappRecipient[]{
  const raw=required("WHATSAPP_MANAGEMENT_RECIPIENTS_JSON");let parsed:unknown;
  try{parsed=JSON.parse(raw)}catch{throw new Error("WHATSAPP_MANAGEMENT_RECIPIENTS_JSON must be valid JSON.")}
  if(!Array.isArray(parsed)||!parsed.length)throw new Error("At least one WhatsApp management recipient is required.");
  const rows=parsed.map((value,index)=>{const row=value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};const id=String(row.id||"").trim(),name=String(row.name||"").trim(),phone=String(row.phone||"").trim();if(!id||!name||!e164(phone))throw new Error(`WhatsApp recipient ${index+1} must have id, name and an E.164 phone number.`);return{id,name,phone}});
  if(new Set(rows.map(row=>row.id)).size!==rows.length)throw new Error("WhatsApp recipient IDs must be unique.");
  return rows;
}

export function verifyWhatsappWebhookChallenge(url:URL){
  if(url.searchParams.get("hub.mode")!=="subscribe")return null;
  const supplied=Buffer.from(url.searchParams.get("hub.verify_token")||""),expected=Buffer.from(required("WHATSAPP_WEBHOOK_VERIFY_TOKEN"));
  if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return null;
  return url.searchParams.get("hub.challenge");
}

export function verifyWhatsappSignature(rawBody:string,signature:string|null){
  const supplied=signature?.startsWith("sha256=")?signature.slice(7):"";if(!/^[a-f0-9]{64}$/i.test(supplied))return false;
  const expected=createHmac("sha256",required("WHATSAPP_APP_SECRET")).update(rawBody).digest("hex");
  return timingSafeEqual(Buffer.from(supplied,"hex"),Buffer.from(expected,"hex"));
}

export async function sendWhatsappAlert(alert:ManagementAlertCandidate,recipient:WhatsappRecipient):Promise<WhatsappSendResult>{
  const phoneNumberId=required("WHATSAPP_PHONE_NUMBER_ID"),token=required("WHATSAPP_ACCESS_TOKEN"),templateName=required("WHATSAPP_TEMPLATE_NAME"),language=process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim()||"es_MX";
  const allowText=process.env.WHATSAPP_ALLOW_SESSION_TEXT==="true";
  const body=allowText
    ?{messaging_product:"whatsapp",recipient_type:"individual",to:recipient.phone,type:"text",text:{preview_url:false,body:formatManagementAlert(alert)}}
    :{messaging_product:"whatsapp",recipient_type:"individual",to:recipient.phone,type:"template",template:{name:templateName,language:{code:language},components:[{type:"body",parameters:[alert.title,alert.fact,alert.impact,alert.owner,alert.action,alert.deadline].map(text=>({type:"text",text}))}]}};
  const response=await fetch(`https://graph.facebook.com/${encodeURIComponent(graphVersion())}/${encodeURIComponent(phoneNumberId)}/messages`,{method:"POST",cache:"no-store",headers:{authorization:`Bearer ${token}`,"content-type":"application/json"},body:JSON.stringify(body)});
  const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
  if(!response.ok){const root=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload as Record<string,unknown>:{};const error=root.error&&typeof root.error==="object"&&!Array.isArray(root.error)?root.error as Record<string,unknown>:{};throw new Error(`WhatsApp send failed (${response.status})${typeof error.code==="number"?` Meta code ${error.code}`:""}.`)}
  const root=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload as Record<string,unknown>:{};const messages=Array.isArray(root.messages)?root.messages:[];const first=messages[0]&&typeof messages[0]==="object"?messages[0] as Record<string,unknown>:{};const messageId=String(first.id||"");if(!messageId)throw new Error("WhatsApp accepted the request without returning a message ID.");
  return{messageId,recipientId:recipient.id};
}

export type WhatsappStatusUpdate={messageId:string;status:string;timestamp:string;recipientId:string|null;errorCode:string|null};
export function whatsappStatusUpdates(payload:unknown):WhatsappStatusUpdate[]{
  const root=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload as Record<string,unknown>:{};const entries=Array.isArray(root.entry)?root.entry:[];const out:WhatsappStatusUpdate[]=[];
  for(const entryValue of entries){const entry=entryValue&&typeof entryValue==="object"&&!Array.isArray(entryValue)?entryValue as Record<string,unknown>:{};const changes=Array.isArray(entry.changes)?entry.changes:[];for(const changeValue of changes){const change=changeValue&&typeof changeValue==="object"&&!Array.isArray(changeValue)?changeValue as Record<string,unknown>:{};const value=change.value&&typeof change.value==="object"&&!Array.isArray(change.value)?change.value as Record<string,unknown>:{};const statuses=Array.isArray(value.statuses)?value.statuses:[];for(const statusValue of statuses){const status=statusValue&&typeof statusValue==="object"&&!Array.isArray(statusValue)?statusValue as Record<string,unknown>:{};const errors=Array.isArray(status.errors)?status.errors:[];const error=errors[0]&&typeof errors[0]==="object"?errors[0] as Record<string,unknown>:{};const id=String(status.id||"");if(id)out.push({messageId:id,status:String(status.status||"unknown").toUpperCase(),timestamp:String(status.timestamp||""),recipientId:status.recipient_id?String(status.recipient_id):null,errorCode:error.code?String(error.code):null});}}}
  return out;
}
