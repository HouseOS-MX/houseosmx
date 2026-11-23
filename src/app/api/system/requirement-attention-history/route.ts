import {createHash} from 'node:crypto';
import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {hasPropertyAccess} from '@/config/access/permissions';
import {COMMISSIONING_PROPERTY} from '@/domain/commissioning-reset';
import {ATTENTION_SELECTION_DIGEST,attentionSelection,attentionSelectionText,attentionHistoryCommand} from '@/domain/requirement-attention-history';
import {previewSelectedAttention,recordSelectedAttention,readSelectedAttentionReceipt} from '@/server/binding-store';
export const runtime='nodejs';export const dynamic='force-dynamic';
const headers={'cache-control':'no-store'};
const unavailable=()=>Response.json({ok:false,error:'The canonical result is unavailable. Keep the original request and check its recorded receipt before retrying.'},{status:503,headers});
async function access(){const a=await authorizeDataAccess(['SYSTEM_CONFIG_EDIT']);if('response'in a)return a;if(!a.user.active||a.user.role!=='Owner'||!hasPropertyAccess(a.profile,COMMISSIONING_PROPERTY))return{response:Response.json({ok:false,error:'Active Owner access to Apapacho system settings is required.'},{status:403,headers})};return a;}
export async function GET(request:Request){
 try{const a=await access();if('response'in a)return a.response;const q=new URL(request.url).searchParams,id=q.get('requestId');
  if([...q.keys()].some(k=>k!=='requestId')||q.getAll('requestId').length!==1||!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))return Response.json({ok:false,error:'One original request ID is required.'},{status:400,headers});
  return Response.json({ok:true,actorId:a.user.id,...await readSelectedAttentionReceipt(a.user.id,COMMISSIONING_PROPERTY,id)},{headers});
 }catch{return unavailable();}
}
async function post(request:Request){
 try{const a=await access();if('response'in a)return a.response;
  const origin=request.headers.get('origin'),host=request.headers.get('host')||new URL(request.url).host,protocol=request.headers.get('x-forwarded-proto')||new URL(request.url).protocol.replace(':','');
  if(!origin||new URL(origin).origin!==protocol+'://'+host)return Response.json({ok:false,error:'Same-origin Owner action required.'},{status:403,headers});
  const text=await request.text();if(Buffer.byteLength(text)>32768)return Response.json({ok:false,error:'Selection command is too large.'},{status:413,headers});
  let value,selection,command;
  try{
   value=JSON.parse(text);selection=attentionSelection(value?.selection);
   if(createHash('sha256').update(attentionSelectionText(selection)).digest('hex')!==ATTENTION_SELECTION_DIGEST)throw Error('The selection differs from the reviewed Owner decision.');
   if(value?.operation==='PREVIEW_SELECTED_ATTENTION'){
    if(Object.keys(value).sort().join(',')!=='expectedActorId,operation,selection'||value.expectedActorId!==a.user.id)throw Error('The account or reviewed scope changed.');
   }else command=attentionHistoryCommand(value,a.user.id);
  }catch(e){return Response.json({ok:false,error:e instanceof Error?e.message:'Invalid selection command.'},{status:400,headers});}
  if(!command)return Response.json({ok:true,actorId:a.user.id,...await previewSelectedAttention(a.user.id,COMMISSIONING_PROPERTY,selection)},{headers});
  const result=await recordSelectedAttention(a.user.id,COMMISSIONING_PROPERTY,command);
  if('conflict'in result)return Response.json({ok:false,...result},{status:409,headers});
  return Response.json({ok:true,actorId:a.user.id,receipt:result},{headers});
 }catch{return unavailable();}
}
export const POST=withHumanAttribution(post);
