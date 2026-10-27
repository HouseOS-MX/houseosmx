import {ClientSecurityChangedError,getClientSecuritySnapshot,isClientSecurityCurrent,rejectCurrentAuthorization} from './client-security-context';
const financialPaths=['/api/integrations/cloudbeds/finance','/api/integrations/cloudbeds/management','/api/reports/accommodation-performance','/api/integrations/parrot/today','/api/integrations/parrot/yesterday','/api/operations/overview-financial-pulse','/api/operations/management-alerts','/api/commercial/financial-health'];
/** Complements server authorization: never deliver an earlier session's read to a later one. */
export function sessionReadGuard(original:typeof fetch,origin:string):typeof fetch{
 return async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,origin);
  const method=(init?.method||(typeof Request!=='undefined'&&input instanceof Request?input.method:'GET')).toUpperCase();
  const protectedRead=url.origin===origin&&url.pathname.startsWith('/api/')&&url.pathname!=='/api/auth/status'&&method==='GET';
  if(!protectedRead)return original(input,init);
  const captured=getClientSecuritySnapshot();
  if(captured.phase==='SIGNED_OUT'||captured.phase==='PAUSED'&&captured.reason!=='verification unavailable')throw new ClientSecurityChangedError();
  const response=await original(input,init);
  if(!isClientSecurityCurrent(captured))throw new ClientSecurityChangedError();
  // 403 on an intentionally restricted operational widget must not revoke other operational access.
  if(response.status===401||response.status===403&&financialPaths.includes(url.pathname))rejectCurrentAuthorization(captured);
  return response;
 };
}

