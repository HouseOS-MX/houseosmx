import {isDeepStrictEqual} from 'node:util';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {screeningProperty,type ScreeningFeed} from '@/domain/guest-screening';
import {getSharedDocumentRaw,commitScreeningEvidence,saveSharedDocument,readSharedDocumentFields,type StoredUser} from './house-store';
import {listGuestCases} from './guest-case-service';
import {screeningSource,type ScreeningSource} from './guest-screening-source';
import {initial,apply,board,casesFor,feed,imageFor,reconcile,requireCheck,ScreeningError,type Actor,type Input,type Registry} from './guest-screening-rules';

const scope='guest-screening-v1-'+screeningProperty;
const imageScope=(id:string)=>'guest-id-v1-'+screeningProperty+'-'+id;
function checkProperty(){
 if((process.env.CLOUDBEDS_PROPERTY_ID||screeningProperty)!==screeningProperty)throw Error('Property mismatch.');
}
async function sourceAt(now:Date):Promise<ScreeningSource>{
 try{return await screeningSource(now)}
 catch{return {fresh:false,complete:false,people:[],asOf:null,today:birthdayCalendarDate(now.toISOString())}}
}
function registry(value:unknown){
 const r=value as Registry;
 if(!r||!Array.isArray(r.holds)||!Array.isArray(r.history)||!Array.isArray(r.reviews))throw Error('Verification unavailable.');
 return r;
}
async function normalize(input:Input){
 requireCheck(input.redacted===true&&typeof input.image==='string'&&input.image.length<2_800_000,'Choose a redacted ID under 2 MiB.');
 const match=/^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/]+=*)$/.exec(input.image);
 requireCheck(match,'Choose a JPEG, PNG or WebP image.');
 const {normalizeStaffPhoto}=await import('./staff-photo-storage');
 try{return (await normalizeStaffPhoto(Buffer.from(match[2],'base64'),match[1],true)).toString('base64')}
 catch{throw new ScreeningError('Use a valid, non-animated JPEG, PNG or WebP up to 2 MiB.')}
}
type Viewer=StoredUser&Actor;
async function sync(actor?:Viewer,input?:Input,selected?:string){
 checkProperty();
 for(let attempt=0;attempt<4;attempt++){
  const now=new Date(),at=now.toISOString();
  const [doc,source,rows]=await Promise.all([getSharedDocumentRaw(scope),sourceAt(now),listGuestCases()]);
  const reg=doc?structuredClone(registry(doc.state)):initial();
  const revision=doc?.revision??0;
  const previous=reg.feed,historyLength=reg.history.length;
  reconcile(reg,source,at);
  let result:ReturnType<typeof apply>|undefined;
  let bytes:Uint8Array<ArrayBuffer>|undefined;
  let imageWrite;
  if(actor&&input){
   const caseId=typeof input.caseId==='string'?input.caseId:undefined;
   result=apply(reg,input,actor,source,casesFor(rows,reg,source,caseId),at);
   if(input.action==='upload'||input.action==='removeImage'){
    const review=reg.reviews.find(r=>r.id===result!.id)!;
    const state=input.action==='upload'?{reviewId:review.id,webp:await normalize(input)}:{removed:true};
    imageWrite={scope:imageScope(review.id),state,expectedRevision:review.imageRevision!-1};
   }else if(input.action==='view'){
    const review=imageFor(reg,input,actor);
    const image=await getSharedDocumentRaw(imageScope(review.id));
    const data=image?.state as {reviewId?:string;webp?:string}|undefined;
    requireCheck(image?.revision===review.imageRevision&&data?.reviewId===review.id&&typeof data.webp==='string'&&data.webp.length,
      'The saved ID could not be verified. Ask management for help.',409);
    bytes=new Uint8Array(Buffer.from(data.webp,'base64'));
   }
   reconcile(reg,source,at);
  }
  const queue=casesFor(rows,reg,source);
  reg.feed=feed(reg,source,at,queue.length);
  const updated=reg.history.length!==historyLength||!previous||!isDeepStrictEqual({...previous,now:at},reg.feed);
  if(updated&&(doc||reg.history.length||queue.length)){
   // Both evidence and its reference are protected by the same revision check.
   // An ID view cannot leave the server before its audit record is durable.
   const saved=imageWrite&&actor?await commitScreeningEvidence({scope,state:reg,expectedRevision:revision},imageWrite,actor):
     await saveSharedDocument(scope,reg,revision,input&&actor?actor.displayName:'SYSTEM · Guest verification');
   if(!saved.ok)continue;
  }
  return {result,bytes,feed:reg.feed,board:actor&&!input?board(reg,actor,source,selected?casesFor(rows,reg,source,selected):queue):undefined};
 }
 throw new ScreeningError('Another device updated the register. Refresh and retry.',409);
}
export async function refreshGuestScreening(){
 const {feed}=await sync();
 return feed.fresh?feed.complete?'CURRENT':'PARTIAL':'UNAVAILABLE';
}
export async function screeningBoard(actor:Viewer,selected?:string){
 return (await sync(actor,undefined,selected)).board!;
}
export async function decideScreening(actor:Viewer,input:Input){
 const {result,bytes}=await sync(actor,input);
 return bytes??result!;
}
export async function screeningFeed(manage:boolean):Promise<ScreeningFeed>{
 checkProperty();
 const now=new Date(),at=now.toISOString();
 const doc=await readSharedDocumentFields(scope,['feed']);
 const data=(doc?.state as Registry|undefined)?.feed;
 if(!doc){
  // An empty register has nothing to match. Do not query the guest list on every idle poll.
  return {ok:true,alerts:[],pending:0,active:0,fresh:true,complete:true,asOf:null,canVerify:true,canManage:manage,now:at};
 }
 if(!data?.ok||!Array.isArray(data.alerts))throw Error('Screening unavailable.');
 const age=now.getTime()-Date.parse(data.now);
 const fresh=data.fresh&&age>=0&&age<6*60_000&&now.getTime()<=(data.validUntil??Date.parse(data.asOf??'')+300_000)&&birthdayCalendarDate(at)===birthdayCalendarDate(data.now);
 return {...data,now:at,canManage:manage,pending:manage?data.pending:0,active:manage?data.active:data.alerts.length,
  fresh,complete:fresh&&data.complete};
}
