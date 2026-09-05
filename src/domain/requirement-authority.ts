import type {Requirement} from "@/domain/requirement";

export type DeadlineExtensionAuthority="MANAGER"|"GM";

/**
 * Decision 33: normal work may be extended by a scoped manager; urgent,
 * critical, guest-impact and arrival work requires GM authority. The caller
 * supplies arrival classification from the authoritative source because the
 * generic Requirement intentionally does not invent source semantics.
 */
export function deadlineExtensionAuthority(requirement:Requirement,input:{isArrivalWork?:boolean}={}):DeadlineExtensionAuthority{
  if(requirement.priority==="CRITICAL"||requirement.priority==="HIGH")return"GM";
  if(requirement.source==="GUEST"||Boolean(requirement.guestCaseId))return"GM";
  if(input.isArrivalWork)return"GM";
  return"MANAGER";
}

export function roleCanExtendDeadline(role:string,authority:DeadlineExtensionAuthority){
  if(authority==="MANAGER")return true;
  return role==="General Manager"||role==="Owner";
}
