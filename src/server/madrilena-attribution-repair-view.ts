import {MADRILENA_REPAIR as r} from './madrilena-attribution-repair-proof';
import {reviewMadrilenaRestoration,restoreMadrilenaAttribution} from './madrilena-attribution-repair';

type Principal=Parameters<typeof reviewMadrilenaRestoration>[0];
const headers={'cache-control':'private, no-store','content-type':'text/html; charset=utf-8','x-frame-options':'DENY','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function render(outcome:Awaited<ReturnType<typeof reviewMadrilenaRestoration>>,p:Principal){
 const data=outcome as typeof outcome&{reviewedHash?:string;actorUserId?:string;actor?:string;occurredAt?:string},url=`/api/bar/inventory-standard?propertyId=${r.propertyId}&view=${r.view}`;
 const input=(name:string,value:string)=>`<input type="hidden" name="${name}" value="${escape(value)}">`;
 return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Madrileña attribution repair</title><style>body{font:16px system-ui;max-width:42rem;margin:3rem auto;padding:0 1rem;line-height:1.5}button{font:inherit;padding:.7rem}code{overflow-wrap:anywhere}</style><main><h1>Madrileña attribution repair</h1><p>${escape(data.message)}</p><p>Request: <code>${r.id}</code></p>${data.actor?`<p>Executed by ${escape(data.actor)} at ${escape(data.occurredAt)}.</p>`:''}${data.reviewedHash?`<p>Reviewed saved revision: 135. Exactly 27 metadata fields return to their captured original authors. This action is attributed separately to ${escape(p.user.displayName)}.</p><p>The current bottle confirmation and its original actor/time remain unchanged. Price confirmation stays false. Stock, MIN/PAR, prices, orders, receipts, alerts and guest records are not changed.</p><p>Saved-state fingerprint: <code>${escape(data.reviewedHash)}</code></p><form method="post" action="${url}">${input('action','RESTORE_CAPTURED_ATTRIBUTION')}${input('requestId',r.id)}${input('reviewedHash',data.reviewedHash)}${input('actorUserId',data.actorUserId!)}<button type="submit">Restore these 27 attribution fields</button></form>`:''}<p><a href="${url}&receipt=1">Check the original request receipt</a></p><p>If submission is interrupted, check this receipt. Do not create a new request or repeat a confirmation.</p></main></html>`,{status:data.status,headers});
}
export function validRepairQuery(request:Request){const q=new URL(request.url).searchParams;return [...q.keys()].length===(q.has('receipt')?3:2)&&(!q.has('receipt')||(request.method==='GET'&&q.getAll('receipt').length===1&&q.get('receipt')==='1'))&&q.getAll('view').length===1&&q.get('view')===r.view&&q.getAll('propertyId').length===1&&q.get('propertyId')===r.propertyId;}
export async function repairReviewResponse(p:Principal,receiptOnly=false){return render(await reviewMadrilenaRestoration(p,receiptOnly),p);}
export async function repairSubmitResponse(request:Request,p:Principal){
 if(request.headers.get('origin')!==new URL(request.url).origin||!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type')||'')||request.headers.get('sec-fetch-site')==='cross-site')return new Response('Same-origin reviewed form required.',{status:403,headers});
 const reader=request.body?.getReader();let text='',size=0;const chunks:Uint8Array[]=[];
 if(!reader)return new Response('Reviewed form required.',{status:400,headers});
 for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>2048){await reader.cancel();return new Response('Reviewed form is too large.',{status:400,headers});}chunks.push(chunk.value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}text=new TextDecoder().decode(bytes);
 const form=new URLSearchParams(text);if([...form.keys()].some(key=>form.getAll(key).length!==1))return new Response('Duplicate form fields are invalid.',{status:400,headers});
 return render(await restoreMadrilenaAttribution(p,Object.fromEntries(form)),p);
}
