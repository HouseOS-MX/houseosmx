import {canEnterDeskCash} from '@/domain/desk-cash';
import sharp from 'sharp';
import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {accountingAccess,accountingHistory,ACCOUNTING_PROPERTY} from '@/server/accounting-expenses';
import {ExpenseError} from '@/domain/accounting-expenses';
import {financialCalendarDate} from '@/domain/payment-reporting';
import {getSharedDocumentRaw} from '@/server/house-store';
import {evidenceAttributionScope} from '@/server/evidence-attribution';
import {receiptDigest,receiptOwner,verifyCashReceipt} from '@/server/cash-receipt';
import {readEvidence,storeEvidence} from '@/server/evidence-store';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(error:string,status:number)=>Response.json({ok:false,error},{status,headers});

// The expense is always written by Accounting. This endpoint handles only private evidence.
export const POST=withHumanAttribution(async(request:Request)=>{
 try{
  const auth=await authorizeDataAccess(['MONEY_CONTROL','FRONT_DESK_VIEW']);if('response'in auth)return auth.response;
  if(!canEnterDeskCash(auth.user,auth.profile))accountingAccess(auth.profile,ACCOUNTING_PROPERTY);
  if(request.headers.get('content-type')!=='image/jpeg')return fail('Cash requests have been retired. Refresh and use Cash expense for money already spent.',410);
  const max=3*1024*1024;
  if(Number(request.headers.get('content-length'))>max)return fail('Choose a smaller receipt photo.',413);
  const bytes=await request.arrayBuffer();
  if(!bytes.byteLength||bytes.byteLength>max)return fail('Use a receipt photo up to 3 MB.',413);
  if(new Uint8Array(bytes)[0]!==255||new Uint8Array(bytes)[1]!==216)return fail('Invalid receipt image.',400);
  const image=await sharp(Buffer.from(bytes),{limitInputPixels:16000000}).rotate().resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).jpeg({quality:86}).toBuffer().catch(()=>null);
  if(!image)return fail('Unable to read this photo. Try a different image.',400);
  const date=financialCalendarDate(new Date().toISOString())!,workId=receiptOwner(auth.user.id),stableId=receiptDigest(image);
  const receipt=await storeEvidence({date,workId,stableId,name:'receipt.jpg',contentType:'image/jpeg',bytes:Uint8Array.from(image).buffer,uploadedBy:auth.user.displayName}).catch(async error=>{
   // A previous upload can have completed before its response reached the form.
   const path=date+'/'+workId+'/'+stableId+'-receipt.jpg';
   const existing=(await getSharedDocumentRaw(evidenceAttributionScope(path)))?.state as {uploadedByUserId?:string;humanAttribution?:{uploadedBy?:{actorUserId?:string}}}|undefined;
   if(existing?.uploadedByUserId!==auth.user.id||existing?.humanAttribution?.uploadedBy?.actorUserId!==auth.user.id)throw error;
   await verifyCashReceipt(path,auth.user.id);
   return {path};
  });
  return Response.json({ok:true,path:receipt.path},{headers});
 }catch(e){return e instanceof ExpenseError?fail(e.message,e.status):fail('Receipt upload could not be confirmed. No expense has been posted.',503)}
});

export async function GET(request:Request){
 try{
  const auth=await authorizeDataAccess(['MONEY_CONTROL']);if('response'in auth)return auth.response;
  const id=new URL(request.url).searchParams.get('expenseId');
  if(!id)return fail('Select a saved expense.',400);
  const result=await accountingHistory(auth.profile,id,null,null);
  if(!('record' in result)||!result.record?.receiptPath)return fail('No receipt attached.',404);
  const {bytes}=await readEvidence(result.record.receiptPath);
  return new Response(Uint8Array.from(bytes),{headers:{...headers,'Content-Type':'image/jpeg','Content-Disposition':'inline; filename="receipt.jpg"'}});
 }catch(e){return e instanceof ExpenseError?fail(e.message,e.status):fail('Receipt unavailable.',503)}
}
