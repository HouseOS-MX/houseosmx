import type {OperationalException} from "@/domain/types";

export type ExceptionTemporalScope="OPERATING_DAY"|"PERSISTENT";

const ISO_DATE=/\b(20\d{2}-\d{2}-\d{2})\b/;

/**
 * Roster gaps describe a failure of coverage on one operating day.
 * Other exception kinds remain persistent until explicitly resolved because
 * House OS cannot safely infer that their consequence disappeared at midnight.
 */
export function exceptionTemporalScope(item:OperationalException):ExceptionTemporalScope{
  return item.kind==="ROSTER_GAP"?"OPERATING_DAY":"PERSISTENT";
}

/**
 * Existing roster-gap records predate an explicit effective-date field, so the
 * operating date is recovered from their source truth. We deliberately do not
 * use createdAt: creation time is not proof of the day the exception concerns.
 */
export function exceptionEffectiveDate(item:OperationalException):string|null{
  for(const value of [item.sourceRef,item.title,item.detail,item.outcome,item.deadline]){
    const match=value?.match(ISO_DATE);
    if(match)return match[1];
  }
  return null;
}

/**
 * Determines whether an exception is allowed to influence the live House State.
 * Historical day-scoped failures stay recorded, but stop contaminating today's
 * management condition. Undated day-scoped records remain active conservatively
 * until their source date can be established.
 */
export function exceptionAffectsHouseState(item:OperationalException,operatingDate:string):boolean{
  if(item.status==="RESOLVED")return false;
  if(exceptionTemporalScope(item)==="PERSISTENT")return true;
  const effectiveDate=exceptionEffectiveDate(item);
  return effectiveDate===null||effectiveDate===operatingDate;
}
