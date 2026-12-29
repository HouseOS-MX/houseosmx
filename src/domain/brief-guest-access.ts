export interface BriefGuestAccess {
 guestAccess?:'HOUSE'|'OUTSIDE';
 securityPlan?:string;
}
export function guestAccessFields(from:BriefGuestAccess):BriefGuestAccess{
 return {...(from.guestAccess?{guestAccess:from.guestAccess}:{}),...(from.securityPlan!==undefined?{securityPlan:from.securityPlan}:{})};
}

export function hasSecurityPlan(value?:string){
 const cleaned=value?.trim().toLowerCase().replace(/[\s.?!-]+$/g,'')||'';
 return /[a-záéíóúñ]{2,}/i.test(cleaned)&&! /^(?:tbd|tbc|none|pending|unknown|n\/?a|to be confirmed|por confirmar|pendiente|sin definir|no)$/i.test(cleaned);
}
type Admission=BriefGuestAccess&{guestPromise?:string;intention?:string;decisionRules?:string[]};
export function mentionsVisitors(plan:Admission){
 return /\b(outsiders?|outside guests?|non[- ]?residents?|non[- ]?guests?|external guests?|open to (the )?public|visitantes externos|publico en general|no huespedes)\b/i.test([plan.guestPromise,plan.intention,...plan.decisionRules??[]].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,''));
}
/** An organizer declares admission. A public calendar listing alone says nothing about who can attend. */
export function guestAccessError(value:Admission,published:boolean,prior?:Admission){
 if(value.guestAccess!==undefined&&value.guestAccess!=='HOUSE'&&value.guestAccess!=='OUTSIDE')return 'Choose a valid guest access option.';
 if(value.securityPlan!==undefined&&(typeof value.securityPlan!=='string'||value.securityPlan.length>2000))return 'Use up to 2,000 characters for the Security plan.';
 if(published&&!value.guestAccess&&(prior?.guestAccess==='OUTSIDE'||mentionsVisitors(value)&&(!prior||prior.guestAccess||!mentionsVisitors(prior))))
  return 'Confirm Guest access before publishing a brief that mentions outside guests.';
 if(published&&value.guestAccess==='OUTSIDE'&&!hasSecurityPlan(value.securityPlan))return 'Outside guests require a Security plan before publication. Add entry, capacity and escalation instructions under Guest access.';
 return null;
}
