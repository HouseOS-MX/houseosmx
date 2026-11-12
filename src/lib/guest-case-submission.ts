import {getClientSecuritySnapshot,scopedClientCacheKey,type ClientSecuritySnapshot} from './client-security-context';

export type GuestCaseSubmission={body:string;identity:string;guestLabel:string;categoryLabel:string};
const key=(authority:ClientSecuritySnapshot)=>scopedClientCacheKey('guest-case-submission-v1',authority);
function verified(authority:ClientSecuritySnapshot){const current=getClientSecuritySnapshot();if(authority.phase!=='VERIFIED'||!authority.identity||current.phase!=='VERIFIED'||current.identity!==authority.identity)throw Error('Session verification is required to recover this submission.');}
/** Reuse the existing property/account/permission-scoped cache and its sign-out purge.
 * Only a submitted, unresolved action is retained; never use it as server authority. */
export function pendingGuestCaseSubmission(authority:ClientSecuritySnapshot):GuestCaseSubmission|null{
 verified(authority);const raw=window.localStorage.getItem(key(authority));if(!raw)return null;
 const saved=JSON.parse(raw) as GuestCaseSubmission;
 if(saved.identity!==authority.identity||typeof saved.body!=='string'||saved.body.length>65536||typeof saved.guestLabel!=='string'||typeof saved.categoryLabel!=='string')throw Error('Saved retry details are incomplete. Check Guest care before starting another incident.');
 const payload=JSON.parse(saved.body);if(!payload||!['CREATE','CREATE_CONDUCT'].includes(payload.action)||typeof payload.reservationID!=='string'||typeof payload.detail!=='string')throw Error('Saved retry details are incomplete. Check Guest care before starting another incident.');
 return saved;
}
export function retainGuestCaseSubmission(saved:GuestCaseSubmission,authority:ClientSecuritySnapshot){
 verified(authority);if(saved.identity!==authority.identity||saved.body.length>65536)throw Error('This submission cannot be retained safely. Nothing was submitted.');
 const previous=pendingGuestCaseSubmission(authority);if(previous&&previous.body!==saved.body)throw Error('An earlier submission still needs confirmation. Reopen Guest issue to recover it.');
 window.localStorage.setItem(key(authority),JSON.stringify(saved));
 if(window.localStorage.getItem(key(authority))!==JSON.stringify(saved))throw Error('This browser cannot retain the retry safely. Nothing was submitted.');
}
export function confirmGuestCaseSubmission(saved:GuestCaseSubmission,authority:ClientSecuritySnapshot){
 verified(authority);const previous=pendingGuestCaseSubmission(authority);if(previous?.body===saved.body)window.localStorage.removeItem(key(authority));
}
