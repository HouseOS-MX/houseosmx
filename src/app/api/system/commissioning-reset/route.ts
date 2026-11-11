import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {previewCommissioningReset,commitCommissioningReset} from '@/server/binding-store';
import {COMMISSIONING_PROPERTY,baselineResetCommand} from '@/domain/commissioning-reset';
import {hasPropertyAccess} from '@/config/access/permissions';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const unavailable=()=>Response.json({ok:false,error:'Reset storage is unavailable. No reset result is confirmed. Keep this request and check its recorded result before retrying.'},{status:503,headers});
async function access(){const a=await authorizeDataAccess(['SYSTEM_CONFIG_EDIT']);if('response'in a)return a;if(!a.user.active||a.user.role!=='Owner'||!hasPropertyAccess(a.profile,COMMISSIONING_PROPERTY))return{response:Response.json({ok:false,error:'Owner property access required.'},{status:403,headers})};return a;}
export async function GET(request:Request){
 try{const a=await access();if('response'in a)return a.response;const q=new URL(request.url).searchParams;
 if([...q.keys()].some(k=>k!=='requestId'))return Response.json({ok:false,error:'Reset scope is server-owned.'},{status:400,headers});
 const id=q.get('requestId');if(id&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return Response.json({ok:false,error:'Invalid request ID.'},{status:400,headers});
 return Response.json({ok:true,actorId:a.user.id,...await previewCommissioningReset(a.user.id,COMMISSIONING_PROPERTY,id||undefined)},{headers});
 }catch{return unavailable();}
}
async function post(request:Request){
 try{const a=await access();if('response'in a)return a.response;
 const origin=request.headers.get('origin'),host=request.headers.get('host')||new URL(request.url).host,protocol=request.headers.get('x-forwarded-proto')||new URL(request.url).protocol.replace(':','');
 if(!origin||new URL(origin).origin!==protocol+'://'+host)return Response.json({ok:false,error:'Same-origin reset required.'},{status:403,headers});
 const text=await request.text();if(Buffer.byteLength(text)>2048)return Response.json({ok:false,error:'Reset command is too large.'},{status:413,headers});
 let command;try{command=baselineResetCommand(JSON.parse(text),a.user.id);}catch(e){return Response.json({ok:false,error:e instanceof Error?e.message:'Invalid reset command.'},{status:400,headers});}
 const result=await commitCommissioningReset(a.user.id,COMMISSIONING_PROPERTY,command);
 if('conflict'in result)return Response.json({ok:false,...result},{status:409,headers});
 return Response.json({ok:true,receipt:result},{headers});
 }catch{return unavailable();}
}
export const POST=withHumanAttribution(post);
