export type ProviderErrorCode=
  |"SUPABASE_TIMEOUT"
  |"SUPABASE_ORIGIN_UNAVAILABLE"
  |"SUPABASE_NETWORK_FAILURE"
  |"AUTH_PROVIDER_UNAVAILABLE";

export class ProviderUnavailableError extends Error{
  readonly code:ProviderErrorCode;
  readonly status:number;
  readonly requestId:string;
  readonly durationMs:number;
  constructor(input:{code:ProviderErrorCode;message:string;status?:number;requestId:string;durationMs:number;cause?:unknown}){
    super(input.message,{cause:input.cause});this.name="ProviderUnavailableError";this.code=input.code;this.status=input.status??503;this.requestId=input.requestId;this.durationMs=input.durationMs;
  }
}

export function isProviderUnavailableError(error:unknown):error is ProviderUnavailableError{return error instanceof ProviderUnavailableError;}

export function providerUnavailableResponse(error:unknown,code?:ProviderErrorCode){
  if(!isProviderUnavailableError(error))throw error;
  const auth=code==="AUTH_PROVIDER_UNAVAILABLE";
  return Response.json({ok:false,error:auth?"House OS connectivity is degraded. The authentication provider is unavailable; access was not granted.":"House OS connectivity is degraded. Canonical storage is unavailable; the request was not completed.",code:code??error.code,...(auth?{providerCode:error.code}:{}),requestId:error.requestId},{status:503,headers:{"cache-control":"no-store","retry-after":"10"}});
}
