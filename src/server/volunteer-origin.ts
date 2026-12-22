export function volunteerOrigin(request:Request){
 const url=new URL(request.url);
 const host=request.headers.get('host')||url.host;
 const scheme=request.headers.get('x-forwarded-proto')||url.protocol.slice(0,-1);
 return (scheme==='https'||scheme==='http')&&request.headers.get('origin')===scheme+'://'+host;
}
