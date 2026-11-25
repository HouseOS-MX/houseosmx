import {createHash} from 'node:crypto';
import {authorizeDataAccess} from '@/server/data-access';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {OWNER_ATTENTION_PROPERTY,ownerAttentionAction,ownerAttentionRequestId,validOwnerAttentionReceipt,validOwnerAttentionPreview,validOwnerAttentionList} from '@/domain/owner-attention-review';
import {loadOwnerAttentionReview} from '@/server/owner-attention-review';
import {previewOwnerAttention,recordOwnerAttention,readOwnerAttentionReceipt} from '@/server/binding-store';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {createOwnerReadDiagnostic,withOwnerReadDiagnostic,ownerReadPhase,ownerReadDiagnosticHeaders,type OwnerReadDiagnostic} from '@/server/owner-attention-read-diagnostic';
const headers={'cache-control':'no-store'};
export const runtime='nodejs';export const dynamic='force-dynamic';
const unavailable=(diagnostic?:OwnerReadDiagnostic)=>Response.json({ok:false,error:'Canonical Owner review is unavailable. No result is confirmed; keep the original request reference.'},{status:503,headers:{...headers,...ownerReadDiagnosticHeaders(diagnostic)}});
async function access(){const a=await authorizeDataAccess(['SYSTEM_CONFIG_EDIT']);if('response'in a)return a;if(!a.user.active||a.user.role!=='Owner'||!hasPermission(a.profile,'SYSTEM_CONFIG_EDIT')||!hasPropertyAccess(a.profile,OWNER_ATTENTION_PROPERTY))return{response:Response.json({ok:false,error:'Active Owner system/property access is required.'},{status:403,headers})};return a;}
export async function GET(request:Request){let diagnostic:OwnerReadDiagnostic|undefined;try{const a=await access();if('response'in a)return a.response;const q=new URL(request.url).searchParams;
 if(q.size===0){diagnostic=createOwnerReadDiagnostic();return await withOwnerReadDiagnostic(diagnostic,async()=>{const review=await loadOwnerAttentionReview(a.user.id);if(!validOwnerAttentionList(review)){ownerReadPhase('OUTPUT_SHAPE');return unavailable(diagnostic);}return Response.json({ok:true,actorId:a.user.id,review},{headers});});}
 if(q.size!==1||q.getAll('requestId').length!==1||!ownerAttentionRequestId(q.get('requestId')))return Response.json({ok:false,error:'One original request ID is required.'},{status:400,headers});
 const requestId=q.get('requestId')!,result=await readOwnerAttentionReceipt(a.user.id,OWNER_ATTENTION_PROPERTY,requestId);
 if(!result||result.receipt!==null&&(!validOwnerAttentionReceipt(result.receipt)||result.receipt.actorUserId!==a.user.id||result.receipt.requestId!==requestId))return unavailable();
 return Response.json({ok:true,actorId:a.user.id,requestId,...result},{headers});
 }catch{return unavailable(diagnostic);}}
async function post(request:Request){try{const a=await access();if('response'in a)return a.response;
 const origin=request.headers.get('origin'),host=request.headers.get('host')||new URL(request.url).host,protocol=request.headers.get('x-forwarded-proto')||new URL(request.url).protocol.replace(':','');
 if(!origin||new URL(origin).origin!==protocol+'://'+host)return Response.json({ok:false,error:'Same-origin Owner action required.'},{status:403,headers});
 const text=await request.text();if(Buffer.byteLength(text)>32768)return Response.json({ok:false,error:'Review command is too large.'},{status:413,headers});
 let command;try{command=ownerAttentionAction(JSON.parse(text),a.user.id);}catch(e){return Response.json({ok:false,error:e instanceof Error?e.message:'Invalid review command.'},{status:400,headers});}
 const digest=createHash('sha256').update(command.versions.map(v=>`${v.id}|${v.updatedAt}|${v.rowHash}`).join('\n')).digest('hex');
 if(command.operation==='PREVIEW_ATTENTION_ARCHIVE'){const preview=await previewOwnerAttention(a.user.id,OWNER_ATTENTION_PROPERTY,command.versions,command.reason);if(!validOwnerAttentionPreview(preview,command.versions)||preview.selectionDigest!==digest)return unavailable();return Response.json({ok:true,actorId:a.user.id,preview},{headers});}
 if(command.selectionDigest!==digest)return Response.json({ok:false,error:'The selected versions differ from the original preview.'},{status:400,headers});
 const result=await recordOwnerAttention(a.user.id,OWNER_ATTENTION_PROPERTY,command);
 if('conflict'in result)return Response.json({ok:false,...result},{status:409,headers});
 if(!validOwnerAttentionReceipt(result)||result.actorUserId!==a.user.id||result.requestId!==command.requestId||result.selectionDigest!==digest||result.previewToken!==command.previewToken||result.reason!==command.reason)return unavailable();
 return Response.json({ok:true,actorId:a.user.id,receipt:result},{headers});
 }catch{return unavailable();}}
export const POST=withHumanAttribution(post);
