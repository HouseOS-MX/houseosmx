import type {CalendarEvent,MarketingItem,MarketingStage} from "./tools";

export function marketingArchived(item:MarketingItem,event?:CalendarEvent|null){
 return item.status==="ARCHIVED"||event?.status==="ARCHIVED"||!!event?.briefArchive||!!event?.recurrenceArchived;
}

export function marketingCapture(item:MarketingItem){
 return item.channel?.trim().toLowerCase()==="content library"||/\bcontent capture$/i.test(item.title?.trim());
}

export function marketingOwnerId(item:MarketingItem,event?:CalendarEvent|null){
 // Only the explicit roster link identifies a person. Free-text owners can be ambiguous.
 return item.owner?.trim().toLowerCase()==="event lead"?event?.eventLeadPersonId??null:null;
}

export function marketingNeedsDecision(item:MarketingItem){
 return item.promiseStatus==="PENDING"||item.promiseStatus==="REJECTED"||
  (!!item.operationalPromise?.trim()&&item.promiseStatus!=="ACCEPTED");
}

export function marketingStageAllowed(item:MarketingItem,stage:MarketingStage){
 return !marketingNeedsDecision(item)||stage==="BRIEF"||stage==="CREATIVE";
}

export function marketingComplete(item:MarketingItem){
 if(marketingNeedsDecision(item))return false;
 // Publishing an announcement is different from capturing the requested footage.
 return item.stage==="RESULTS"||item.stage===(marketingCapture(item)?"CAPTURED":"PUBLISHED");
}
