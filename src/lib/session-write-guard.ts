export type SessionVerification='AUTHENTICATED'|'VERIFICATION_UNAVAILABLE'|'CONFIRMED_UNAUTHENTICATED';

/** An additional client interlock; every server route still authorizes independently. */
export function sessionWriteGuard(request:typeof fetch,verification:()=>SessionVerification,origin:string):typeof fetch{
 return async(input,init)=>{
  const target=new URL(input instanceof Request?input.url:String(input),origin);
  const method=(init?.method||(input instanceof Request?input.method:'GET')).toUpperCase();
  const authenticationAction=['/api/auth/login','/api/auth/bootstrap','/api/auth/logout'].includes(target.pathname);
  if(target.origin===origin&&!['GET','HEAD','OPTIONS'].includes(method)&&!authenticationAction&&verification()!=='AUTHENTICATED'){
   throw new Error('Changes were not saved. Session verification is unavailable; retry after verification succeeds.');
  }
  return request(input,init);
 };
}
