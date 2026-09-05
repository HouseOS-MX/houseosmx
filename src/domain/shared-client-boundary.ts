export function sharedCacheKey(storageKey:string,userId:string,scope:string){return `${storageKey}:user:${encodeURIComponent(userId)}:scope:${encodeURIComponent(scope)}`;}
export function sharedFailureStatus(status:number):"ERROR"|"CONFLICT"|"OFFLINE"{return status===409?"CONFLICT":status>=400&&status<500?"ERROR":"OFFLINE";}
export function isServerOwnedSharedScope(scope:string){return scope==="access"||scope==="control"||scope==="guest-moments"||/^housekeeping-/.test(scope)||/^frontdesk-late-checkout-/.test(scope);}
