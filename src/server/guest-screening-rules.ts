import {createHash,randomUUID} from 'node:crypto';
import type {CheckDetail,Restriction,ScreenAlert,ScreeningBoard,ScreeningCase,ScreeningFeed} from '@/domain/guest-screening';
import type {GuestCase} from '@/domain/types';
import type {ScreenPerson,ScreeningSource} from './guest-screening-source';

export class ScreeningError extends Error {
 constructor(message:string,readonly status=400){super(message)}
}
export function requireCheck(condition:unknown,message:string,status=400):asserts condition{
 if(!condition)throw new ScreeningError(message,status);
}
export type Actor={id:string;displayName:string;manage:boolean};
export type Input=Record<string,unknown>;
export type Review=Restriction&{owner:string;guestID?:string;imageRevision?:number};
export type Hold=Omit<CheckDetail,'savedName'|'reviewVersion'|'hasImage'>&{key:string;member?:string;ended?:string;closedAt?:string};
type Log=ScreeningBoard['history'][number]&{actor:string;operation?:string;message?:string;alertId?:string};
export type Registry={reviews:Review[];holds:Hold[];history:Log[];feed?:ScreeningFeed};
export const initial=():Registry=>({reviews:[],holds:[],history:[]});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const open=(r:Review)=>r.state==='REVIEW'||r.state==='DENY';
export const live=(r:Review)=>open(r)||r.state==='PENDING';
export const digest=(...args:unknown[])=>createHash('sha256').update(JSON.stringify(args)).digest('hex');
export const normal=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const sameName=(a:string,b:string)=>!!normal(a)&&normal(a)===normal(b);
const memberKey=(p:ScreenPerson)=>digest(p.reservationID,p.guestID,p.name,p.birthDate,p.checkIn,p.checkOut);
function validDay(s:unknown):s is string{
 return typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
}
function text(s:unknown,max:number,min=1){
 requireCheck(typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max,'Enter '+min+' to '+max+' characters.');
 return s.trim();
}
function reason(input:Input){
 const note=text(input.reason,600,6);
 requireCheck(!/\d{8,}|data:image/i.test(note),'Leave document numbers and images out of notes.');
 return note;
}
export function operation(input:Input,actor:Actor){
 requireCheck(typeof input.operationId==='string'&&uuid.test(input.operationId),'Refresh the form and try again.');
 return digest(actor.id,input.operationId);
}
function system(reg:Registry,id:string,at:string,action:string){
 reg.history.push({id,at,action,actor:'system',by:'House OS'});
}
function close(h:Hold,at:string,result:string,ended:string){
 h.result=result;h.closedAt=at;h.ended=ended;h.version++;
}
function raise(h:Hold,at:string){
 h.raisedAt=at;h.tone='red';delete h.ack;
}
function stage(p:ScreenPerson,today:string):ScreenAlert['stage']{
 return p.inHouse?'IN_HOUSE':p.checkIn<=today?'TODAY':'UPCOMING';
}
function basis(r:Review,p:ScreenPerson):Hold['basis']|undefined{
 if(r.guestID&&r.guestID===p.guestID)return 'PROFILE';
 if(sameName(r.name,p.name))return r.birthDate&&r.birthDate===p.birthDate?'NAME_DOB':'NAME';
}
function ensureHold(reg:Registry,r:Review,p:ScreenPerson,at:string,next:ScreenAlert['stage'],match:Hold['basis']){
 const key=digest(r.id,p.reservationID,p.guestID,normal(p.name),p.birthDate,p.checkIn,p.checkOut,next==='MANUAL');
 const member=p.guestID?digest(p.reservationID,p.guestID):undefined;
 // Identity or date changes invalidate a stay decision. Supersede obsolete
 // holds on that person even when other bookings are incomplete.
 if(member)for(const previous of reg.holds){
  if(previous.ended||previous.member!==member||previous.reviewId!==r.id||previous.key===key)continue;
  close(previous,at,'Details changed · check again','SOURCE');
  system(reg,previous.id,at,previous.result!);
 }
 let h=reg.holds.findLast(x=>x.key===key);
 // A stay decision is limited to this individual, identity, reservation and date range.
 if(h?.ended==='DECIDED'){
  if(next!=='IN_HOUSE'||h.stage==='IN_HOUSE'||h.response!=='UPHELD')return;
  // A refused guest subsequently checked in outside House OS.
 }
 if(!h||h.ended){
  const tone=match==='NAME'?'amber':'red';
  h={id:randomUUID(),version:1,key,member,reviewId:r.id,tone,stage:next,raisedAt:at,confirmed:false,arrived:false,
   name:p.name,reservationID:p.reservationID,checkIn:p.checkIn,checkOut:p.checkOut,basis:match,policy:r.state==='DENY'?'DENY':'REVIEW'};
  reg.holds.push(h);
  system(reg,h.id,at,next==='IN_HOUSE'?'Already checked in · contact manager':'Identity check opened');
 }else if(h.stage!==next){
  h.stage=next;h.version++;h.raisedAt=at;delete h.ack;
  if(next==='IN_HOUSE'){h.confirmed=false;delete h.response;delete h.removalStarted;}
  system(reg,h.id,at,next==='IN_HOUSE'?'Check-in during hold':'Arrival stage changed');
 }
 return h;
}
export function reconcile(reg:Registry,source:ScreeningSource,at:string){
 const seen=new Set<string>();
 for(const r of reg.reviews){
  if(!open(r))continue;
  if(r.expiresOn&&r.expiresOn<=source.today){
   r.state='EXPIRED';r.version++;system(reg,r.id,at,'Restriction expired');continue;
  }
  if(!source.fresh)continue;
  for(const p of source.people){
   const match=basis(r,p);
   if(!match)continue;
   const h=ensureHold(reg,r,p,at,stage(p,source.today),match);
   if(h)seen.add(h.id);
  }
 }
 for(const h of reg.holds){
  if(h.ended)continue;
  const r=reg.reviews.find(r=>r.id===h.reviewId);
  if(!r)throw Error('Missing restriction.');
  if(!open(r)){
   close(h,at,'Restriction ended','ENDED');
  }else if(h.stage!=='MANUAL'&&!seen.has(h.id)&&source.fresh){
   if(!source.complete&&!source.closed?.includes(h.reservationID))continue;
   close(h,at,'Stay ended or changed','SOURCE');
  }else continue;
  system(reg,h.id,at,h.result!);
 }
}
export function publicHold(h:Hold):ScreenAlert{
 const {id,tone,stage,ack,raisedAt,version,confirmed}=h;
 return {id,tone,stage:h.reportedInHouse?'IN_HOUSE':stage,...(ack?{ack}:{}),raisedAt,version,confirmed};
}
export function feed(reg:Registry,source:ScreeningSource,now:string,queue:number):ScreeningFeed{
 const active=reg.reviews.filter(open).length;
 return {ok:true,alerts:reg.holds.filter(h=>!h.ended).map(publicHold),canManage:false,canVerify:true,now,
  asOf:source.asOf,validUntil:source.validUntil,fresh:source.fresh,complete:source.complete,active,
  pending:queue+reg.reviews.filter(r=>r.state==='PENDING'||open(r)&&r.reviewOn&&r.reviewOn<=source.today).length};
}
export function casesFor(rows:GuestCase[],reg:Registry,source:ScreeningSource,selected?:string):ScreeningCase[]{
 return rows.flatMap(c=>{
  const conduct=c.conduct;
  if(!conduct||conduct.propertyId!=='8335835769864192'||!conduct.reservationID)return [];
  const requested=c.id===selected;
  if(!requested&&!(conduct.restrictionReview||conduct.blacklistReview==='MANAGEMENT_REVIEW_REQUIRED'))return [];
  if(!requested&&(reg.history.some(l=>l.id===c.id&&l.action==='No restriction requested')||reg.reviews.some(r=>r.caseId===c.id)))return [];
  const people=source.fresh?source.people.filter(p=>p.reservationID===conduct.reservationID&&p.guestID).map(p=>({name:p.name,key:memberKey(p)})):[];
  return [{id:c.id,time:c.time,label:conduct.offenseLabel,reservationID:conduct.reservationID,people}];
 });
}
export function board(reg:Registry,actor:Actor,source:ScreeningSource,cases:ScreeningCase[]):ScreeningBoard{
 const detail=(h:Hold):CheckDetail=>{
  const review=reg.reviews.find(r=>r.id===h.reviewId)!;
  const {key,member,ended,closedAt,...rest}=h;
  return {...rest,savedName:review.name,reviewVersion:review.version,hasImage:review.hasImage};
 };
 const reviews=reg.reviews.filter(r=>actor.manage||r.owner===actor.id&&r.state==='PENDING')
  .map(({guestID,owner,imageRevision,...r})=>actor.manage?r:{...r,birthDate:null}).reverse();
 const alerts=reg.holds.filter(h=>!h.ended).map(detail);
 const recent=reg.holds.filter(h=>h.closedAt&&h.closedAt>=new Date(Date.parse(reg.feed!.now)-86400000).toISOString())
  .sort((a,b)=>b.closedAt!.localeCompare(a.closedAt!)).slice(0,30).map(detail);
 const visible=new Set([...alerts,...recent,...reviews].map(x=>x.id));
 // One access has one audit entry. The register and the desk can retrieve
 // it by their respective identifiers without duplicating the event.
 const history=reg.history.filter(l=>actor.manage||visible.has(l.alertId??l.id)).map(({id,alertId,at,by,action,reason})=>({
  id:actor.manage?id:alertId??id,at,by,action,...(actor.manage?{reason}:{})
 })).reverse();
 return {...reg.feed!,canManage:actor.manage,pending:actor.manage?reg.feed!.pending:reviews.length,active:actor.manage?reg.feed!.active:alerts.length,
  alerts,recent,history,reviews,today:source.today,cases};
}
function manualCheck(reg:Registry,input:Input,source:ScreeningSource,at:string){
 const name=text(input.name,150,2);
 requireCheck(normal(name).length>1,'Enter the full name on the ID.');
 const birthDate=input.birthDate||null;
 requireCheck(!birthDate||validDay(birthDate)&&birthDate<=source.today,'Check the date of birth.');
 const rid=input.reservationID?text(input.reservationID,80):'Walk-in';
 const p:ScreenPerson={name,guestID:null,birthDate:validDay(birthDate)?birthDate:null,reservationID:rid,checkIn:source.today,checkOut:'',inHouse:false};
 const matches=reg.reviews.filter(r=>open(r)&&basis(r,p));
 const holds:Hold[]=[];
 for(const r of matches){
  const existing=reg.holds.find(h=>!h.ended&&h.reviewId===r.id&&h.reservationID===rid&&sameName(h.name,name)&&(h.stage!=='MANUAL'||h.checkIn===source.today&&(h.basis==='NAME'||h.basis==='STAFF')));
  const h=existing??ensureHold(reg,r,p,at,'MANUAL',basis(r,p)!);
  if(h){
   if(h.tone==='amber'&&basis(r,p)==='NAME_DOB'){
    h.basis='NAME_DOB';raise(h,at);h.version++;
    system(reg,h.id,at,'Name and birth date matched at desk');
   }
   if(!h.arrived){h.arrived=true;h.version++;if(h.tone==='red')raise(h,at);}
   holds.push(h);
  }
 }
 const first=holds[0];
 const message=first?'Pause key issue. Open the identity check.':matches.length?'A decision exists for this check. Confirm the outcome with a manager.':
  'No match on the details entered. Check every guest and any open holds.'+(!source.fresh||!source.complete?' Cloudbeds coverage is incomplete. Confirm with management.':'');
 return {message,id:first?.id??randomUUID(),action:'Manual identity check'};
}
// A staff observation opens a private check for this visit only. Do not
// attach the presented name to the register or infer a Cloudbeds profile.
function recognize(reg:Registry,input:Input,source:ScreeningSource,at:string){
 const name=text(input.name,150,2),savedName=text(input.savedName,150,2);
 requireCheck(normal(name).length>1&&normal(savedName).length>1,'Enter the current and previously recorded full names.');
 requireCheck(input.inHouse===undefined||typeof input.inHouse==='boolean','Check whether the person is already inside.');
 reason(input);
 const rid=input.reservationID?text(input.reservationID,80):'Walk-in';
 const reviews=reg.reviews.filter(r=>open(r)&&(!r.expiresOn||r.expiresOn>source.today)&&sameName(r.name,savedName));
 const pause='Pause check-in and contact the duty manager privately.';
 requireCheck(reviews.length===1,'Could not identify one active record. '+pause,409);
 const review=reviews[0];
 // A group reservation alone is never evidence about a specific guest.
 const related=reg.holds.filter(h=>h.reviewId===review.id&&h.reservationID===rid&&sameName(h.name,name)&&
  (h.stage==='MANUAL'?h.checkIn===source.today:!h.ended||h.checkIn<=source.today&&h.checkOut>=source.today));
 const current=related.filter(h=>!h.ended);
 requireCheck(current.length<=1,'Multiple identity checks need review. '+pause,409);
 if(!current.length)requireCheck(!related.some(h=>h.ended==='DECIDED'),'A decision exists for this visit. '+pause,409);
 const person:ScreenPerson={reservationID:rid,name,guestID:null,birthDate:null,checkIn:source.today,checkOut:'',inHouse:false};
 const hold=current[0]??ensureHold(reg,review,person,at,'MANUAL','STAFF');
 requireCheck(hold,'A decision exists for this visit. '+pause,409);
 requireCheck(hold.response!=='UPHELD','A manager has already decided. Check the recorded instructions with them.',409);
 const inside=input.inHouse===true&&!hold.reportedInHouse;
 if(!hold.arrived||hold.tone!=='red'||inside){
  hold.arrived=true;
  if(inside)hold.reportedInHouse=true;
  if(hold.basis==='NAME')hold.basis='STAFF';
  raise(hold,at);hold.version++;
 }
 return {id:hold.id,action:'Staff reported a possible match',message:'Urgent check open. Contact the duty manager and verify identity privately.'};
}
// A manager may authorize a check on return without claiming that the guest
// was already identified. Never infer a refusal, a booking or a verified ID.
function flagArrival(reg:Registry,input:Input,actor:Actor,source:ScreeningSource,at:string){
 manager(actor);
 requireCheck(!input.caseId&&!input.key&&!input.reservationID&&!input.policy,'Use a separate arrival flag without a reservation or restriction.');
 const name=text(input.name,120,2);
 requireCheck(normal(name).length>1,'Enter a guest name.');
 const birthDate=input.birthDate??null;
 requireCheck(birthDate===null||validDay(birthDate)&&birthDate<=source.today,'Check the date of birth.');
 const duplicate=reg.reviews.some(r=>live(r)&&sameName(name,r.name)&&(!birthDate||!r.birthDate||r.birthDate===birthDate));
 requireCheck(!duplicate,'An active or pending entry already exists for this name. Check it before adding another.',409);
 const r:Review={id:randomUUID(),version:1,state:'REVIEW',name,birthDate,hasImage:false,
  owner:actor.id,by:actor.displayName,reason:reason(input),createdAt:at};
 reg.reviews.push(r);
 return {id:r.id,action:'Arrival flag activated',message:'Arrival flag saved. Verify ID on return. No automatic refusal.'};
}
function requestReview(reg:Registry,input:Input,actor:Actor,source:ScreeningSource,cases:ScreeningCase[],at:string){
 const referral=input.caseId?cases.find(c=>c.id===input.caseId):undefined;
 requireCheck(referral||!input.caseId&&actor.manage,'Select a valid Guest Care case.',403);
 const person=input.key&&source.fresh?source.people.find(p=>p.reservationID===referral?.reservationID&&p.guestID&&memberKey(p)===input.key):undefined;
 requireCheck(!input.key||person,'The reservation changed. Refresh and select the individual again.',409);
 requireCheck(person||input.verified===true,'Verify the identity of the individual first.');
 const name=person?.name||text(input.name,150,2);
 const birthDate=person?person.birthDate:input.birthDate;
 requireCheck(normal(name).length>1&&(!birthDate&&person?.guestID||validDay(birthDate)&&birthDate<=source.today),'Verify the full name and date of birth.');
 const guestID=person?.guestID||undefined;
 requireCheck(!reg.reviews.some(r=>live(r)&&(guestID&&r.guestID===guestID||birthDate&&birthDate===r.birthDate&&sameName(name,r.name))),
  'An active or pending review already exists. Ask management to check it.',409);
 const r:Review={id:randomUUID(),version:1,state:'PENDING',name,birthDate:validDay(birthDate)?birthDate:null,hasImage:false,
  owner:actor.id,by:actor.displayName,reason:reason(input),createdAt:at,guestID,caseId:referral?.id,reservationID:referral?.reservationID};
 reg.reviews.push(r);
 return {id:r.id,action:'Review requested',message:'Request saved for management review.'};
}
function manager(actor:Actor){requireCheck(actor.manage,'Management access required.',403)}
function updateHold(h:Hold,input:Input,actor:Actor,at:string){
 let action:string;
 const wasRed=h.tone==='red';
 switch(input.action){
  case 'ack':
   manager(actor);requireCheck(!h.ack,'A manager already took charge.',409);
   h.ack={by:actor.displayName,at};action='Manager took charge';break;
  case 'arrived':
   requireCheck(!h.arrived,'Arrival already reported.',409);
   h.arrived=true;if(wasRed)raise(h,at);action='Arrival reported';break;
  case 'match':case 'different':case 'unsure':
   requireCheck(h.response!=='UPHELD','A manager has already confirmed this restriction.',409);
   h.response=input.action==='match'?'MATCH':input.action==='different'?'DIFFERENT':'UNSURE';
   h.confirmed=input.action==='match';
   if(h.response==='DIFFERENT'&&!wasRed&&h.basis==='NAME'){
    action='Different person · cleared for this stay';close(h,at,action,'DECIDED');
   }else{
    if(!wasRed)raise(h,at);
    action=h.confirmed?'Identity confirmed · management decision needed':h.response==='DIFFERENT'?'Conflicting identity · management review needed':'Identity uncertain · management review needed';
   }
   break;
  case 'remove':
   manager(actor);reason(input);
   requireCheck(h.arrived||h.stage==='IN_HOUSE','Confirm the guest has arrived first.');
   requireCheck(wasRed&&h.confirmed&&h.response==='MATCH','Confirm the identity first.');
   h.removalStarted=true;h.response='UPHELD';h.ack??={by:actor.displayName,at};
   action='Removal started · record the outcome';break;
  case 'clear':case 'override':case 'uphold':case 'handled':
   manager(actor);reason(input);
   if(input.action==='uphold'){
    requireCheck(h.confirmed&&h.response==='MATCH','Confirm the identity first.');
    h.response='UPHELD';action='Restriction upheld · record the outcome';
   }else{
    if(input.action==='handled')requireCheck(h.response==='UPHELD','Confirm the restriction first.');
    if(input.action==='clear')requireCheck(!h.confirmed,'Use a stay exception for a confirmed identity.');
    action=input.action==='clear'?'Different person · cleared by manager':input.action==='override'?'Exception for this stay':h.removalStarted?'Removal outcome recorded':'Restriction handled';
    if(input.action==='override'){delete h.response;delete h.removalStarted;}
    close(h,at,action,'DECIDED');
   }
   h.ack??={by:actor.displayName,at};break;
  default:throw new ScreeningError('Choose a verification action.');
 }
 h.version++;return {id:h.id,action,message:action+'.'};
}
function updateReview(r:Review,input:Input,actor:Actor,today:string,reg:Registry,at:string){
 let action:string;
 if(input.action==='upload'){
  requireCheck(live(r)&&!r.hasImage&&(actor.manage||actor.id===r.owner&&r.state==='PENDING'),'Only an eligible request without an ID can receive an image.',403);
  requireCheck(input.redacted===true,'Confirm redaction before uploading.');
  r.hasImage=true;action='Redacted ID saved';
 }else{
  manager(actor);reason(input);
  switch(input.action){
   case 'approve':case 'renew':{
    const approve=input.action==='approve';
    requireCheck(approve?r.state==='PENDING':open(r),'Review status changed. Refresh first.',409);
    requireCheck(validDay(input.reviewOn)&&input.reviewOn>today,'Select a future review date.');
    requireCheck(!input.expiresOn||validDay(input.expiresOn)&&input.expiresOn>today,'Choose a future expiry date or leave it blank.');
    if(approve){
     requireCheck(input.policy==='REVIEW'||input.policy==='DENY','Choose a restriction.');
     r.state=input.policy;
    }
    r.reviewOn=input.reviewOn;
    r.expiresOn=validDay(input.expiresOn)?input.expiresOn:undefined;
    action=approve?(r.state==='REVIEW'?'Manager review required on return':'Do not admit without management exception'):'Review renewed';break;
   }
   case 'decline':requireCheck(r.state==='PENDING','This review is no longer pending.',409);
    r.state='DECLINED';action='Request declined';break;
   case 'revoke':requireCheck(open(r),'This restriction is no longer active.',409);
    r.state='REVOKED';action='Restriction revoked';break;
   case 'removeImage':
    requireCheck(r.hasImage,'There is no saved image.',409);
    r.hasImage=false;action='Saved ID removed';break;
   default:throw new ScreeningError('Choose a review action.');
  }
 }
 if(input.action==='upload'||input.action==='removeImage'){
  r.imageRevision=(r.imageRevision??0)+1;
  for(const h of reg.holds.filter(h=>!h.ended&&h.reviewId===r.id)){
   h.version++;
   if(input.action==='removeImage'){
    h.confirmed=false;h.response='UNSURE';delete h.removalStarted;raise(h,at);
    system(reg,h.id,at,'ID removed · check identity again');
   }
  }
 }
 r.version++;return {id:r.id,action,message:action+'.'};
}
export function imageFor(reg:Registry,input:Input,actor:Actor){
 const h=reg.holds.find(h=>h.id===input.id&&!h.ended);
 const r=reg.reviews.find(r=>r.id===(h?.reviewId??input.id));
 requireCheck(r&&(h||actor.manage)&&live(r)&&r.hasImage&&r.imageRevision,'No ID available for this review.',403);
 requireCheck(input.version===(h??r).version,'The record changed. Refresh before viewing.',409);
 return r;
}
export function apply(reg:Registry,input:Input,actor:Actor,source:ScreeningSource,cases:ScreeningCase[],at:string){
 const key=operation(input,actor);
 const previous=reg.history.find(l=>l.operation===key);
 requireCheck(!previous,'This action was already recorded. Refresh to see the result.',409);
 const h=reg.holds.find(h=>h.id===input.id&&!h.ended);
 const r=reg.reviews.find(r=>r.id===input.id);
 let result:{id:string;action:string;message:string;alertId?:string};
 if(input.action==='check')result=manualCheck(reg,input,source,at);
 else if(input.action==='recognize')result=recognize(reg,input,source,at);
 else if(input.action==='flag')result=flagArrival(reg,input,actor,source,at);
 else if(input.action==='request')result=requestReview(reg,input,actor,source,cases,at);
 else if(input.action==='dismiss'){
  manager(actor);reason(input);
  const c=cases.find(c=>c.id===input.caseId);
  requireCheck(c&&!reg.reviews.some(r=>r.caseId===c.id&&live(r))&&!reg.history.some(l=>l.id===c.id&&l.action==='No restriction requested'),'This case is no longer pending.',409);
  result={id:c.id,action:'No restriction requested',message:'Review closed without a restriction.'};
 }else if(input.action==='view'){
  // The caller must reauthenticate and persist this audit before serving any bytes.
  const review=imageFor(reg,input,actor);
  result={id:review.id,alertId:h?.id,action:'Redacted ID opened',message:'Access recorded.'};
 }else{
  requireCheck((h||r)&&(h??r)?.version===input.version,'This record changed. Refresh and check the latest decision.',409);
  result=h?updateHold(h,input,actor,at):updateReview(r!,input,actor,source.today,reg,at);
 }
 const note=typeof input.reason==='string'&&input.reason.trim()?reason(input):undefined;
 reg.history.push({...result,reason:note,actor:actor.id,by:actor.displayName,at,operation:key});
 return {ok:true,id:result.id,message:result.message};
}
