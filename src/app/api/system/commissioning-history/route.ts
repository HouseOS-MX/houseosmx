import {isCommissioningHistoryPreview,isCommissioningHistoryReceipt} from '@/domain/commissioning-history';
import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {previewCommissioningHistory,recordCommissioningHistory} from '@/server/binding-store';
import {COMMISSIONING_PROPERTY,resetCommand} from '@/domain/commissioning-reset';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const unavailable=()=>Response.json({ok:false,error:'Commissioning-history storage is unavailable. No commissioning disposition is confirmed. Keep this request and check its recorded result before retrying.'},{status:503,headers});
async function access(){const a=await authorizeDataAccess(['SYSTEM_CONFIG_EDIT']);if('response'in a)return a;if(!a.user.active||a.user.role!=='Owner'||!hasPermission(a.profile,'BED_DISCREPANCY_RECONCILE')||!hasPermission(a.profile,'GUEST_VIEW')||!hasPropertyAccess(a.profile,COMMISSIONING_PROPERTY))return{response:Response.json({ok:false,error:'Owner property access required.'},{status:403,headers})};return a;}
export async function GET(request:Request){
 try{const a=await access();if('response'in a)return a.response;const q=new URL(request.url).searchParams;
 if([...q.keys()].some(k=>k!=='requestId'))return Response.json({ok:false,error:'Commissioning scope is server-owned.'},{status:400,headers});
 const id=q.get('requestId');if(id&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return Response.json({ok:false,error:'Invalid request ID.'},{status:400,headers});
 const result=await previewCommissioningHistory(a.user.id,COMMISSIONING_PROPERTY,id||undefined);if(!isCommissioningHistoryPreview(result))return unavailable();return Response.json({ok:true,actorId:a.user.id,...result},{headers});
 }catch{return unavailable();}
}
async function post(request:Request){
 try{const a=await access();if('response'in a)return a.response;
 const origin=request.headers.get('origin'),host=request.headers.get('host')||new URL(request.url).host,protocol=request.headers.get('x-forwarded-proto')||new URL(request.url).protocol.replace(':','');
 if(!origin||new URL(origin).origin!==protocol+'://'+host)return Response.json({ok:false,error:'Same-origin commissioning action required.'},{status:403,headers});
 const text=await request.text();if(Buffer.byteLength(text)>2048)return Response.json({ok:false,error:'Commissioning command is too large.'},{status:413,headers});
 let command;try{command=resetCommand(JSON.parse(text),a.user.id);}catch(e){return Response.json({ok:false,error:e instanceof Error?e.message:'Invalid reset command.'},{status:400,headers});}
 const result=await recordCommissioningHistory(a.user.id,COMMISSIONING_PROPERTY,command);
 if('conflict'in result)return Response.json({ok:false,...result},{status:409,headers});
 if(!isCommissioningHistoryReceipt(result))return unavailable();return Response.json({ok:true,receipt:result},{headers});
 }catch{return unavailable();}
}
export const POST=withHumanAttribution(post);
