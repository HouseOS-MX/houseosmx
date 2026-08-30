import type {ControlItem,ControlPriority} from "@/domain/control-item";

export type EscalationLevel="NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER";
export type ControlAcknowledgement={controlId:string;acknowledgedAt:string;acknowledgedBy:string;note?:string};
export type EscalationDecision={level:EscalationLevel;reason:string;notify:string[];overdueMinutes:number|null;acknowledged:boolean};

const priorityRank:Record<ControlPriority,number>={CRITICAL:4,HIGH:3,NORMAL:2,LOW:1};
function mexicoClock(){const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(parts.find(x=>x.type==="hour")?.value||0)*60+Number(parts.find(x=>x.type==="minute")?.value||0)}
function parseClock(value:string){const match=value.match(/(\d{1,2}):(\d{2})/);if(!match)return null;const h=Number(match[1]),m=Number(match[2]);return h>=0&&h<24&&m>=0&&m<60?h*60+m:null;}
function relativeDeadline(value:string){const clean=value.trim().toUpperCase();if(clean==="NOW")return mexicoClock();if(clean.includes("30 MIN"))return mexicoClock()+30;if(clean.includes("60 MIN"))return mexicoClock()+60;return parseClock(value);}

export function evaluateEscalation(item:ControlItem,ack?:ControlAcknowledgement|null):EscalationDecision{
  if(["VERIFIED","RESOLVED"].includes(item.status))return{level:"NONE",reason:"Outcome closed",notify:[],overdueMinutes:null,acknowledged:Boolean(ack)};
  const now=mexicoClock();const deadline=relativeDeadline(item.deadline);const overdueMinutes=deadline===null?null:Math.max(0,now-deadline);
  const rank=priorityRank[item.priority];let level:EscalationLevel="NONE";let reason="Open outcome";
  if(item.status==="REJECTED"){level="MANAGER";reason="Verification rejected";}
  if(rank===4){level=overdueMinutes&&overdueMinutes>=15?"OWNER":overdueMinutes&&overdueMinutes>=5?"GM":"MANAGER";reason=overdueMinutes?`Critical outcome overdue ${overdueMinutes} min`:"Critical outcome requires immediate management attention";}
  else if(rank===3){level=overdueMinutes&&overdueMinutes>=15?"GM":overdueMinutes&&overdueMinutes>0?"MANAGER":"ATTENTION";reason=overdueMinutes?`High-priority outcome overdue ${overdueMinutes} min`:"High-priority outcome requires attention";}
  else if(overdueMinutes&&overdueMinutes>0){level=overdueMinutes>=60?"MANAGER":"ATTENTION";reason=`Outcome overdue ${overdueMinutes} min`;}
  if(ack&&level==="ATTENTION")level="NONE";
  const notify=level==="OWNER"?[item.owner,"General Manager","Owner"]:level==="GM"?[item.owner,"General Manager"]:level==="MANAGER"?[item.owner,"Manager on Duty"]:level==="ATTENTION"?[item.owner]:[];
  return{level,reason,notify:[...new Set(notify)],overdueMinutes,acknowledged:Boolean(ack)};
}

export const escalationRank=(level:EscalationLevel)=>({OWNER:5,GM:4,MANAGER:3,ATTENTION:2,NONE:1}[level]);
