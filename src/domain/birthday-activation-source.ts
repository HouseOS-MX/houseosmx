import {birthdayCalendarDate,evaluateBirthdayActivation,type BirthdayDiscovery,type BirthdayActivationInput} from "./birthday-activation";
import type {GuestMomentRecord} from "./guest-moments";

export interface BirthdaySourceGuest {
 reservationID:string;guestID:string|null;guestName:string;birthdayDate:string|null;checkIn:string|null;checkOut:string|null;status:string;
}
/** Exact IDs and overlapping/adjacent source stay dates only. Never names, rooms or DOB similarity. */
export function birthdayMomentForGuest(guest:BirthdaySourceGuest,records:readonly GuestMomentRecord[]) {
 const exact=records.filter(r=>!r.celebrationForKey&&r.guestID&&r.guestID===guest.guestID&&r.birthdayDate===guest.birthdayDate);
 const direct=exact.filter(r=>r.reservationID===guest.reservationID);
 if(direct.length===1)return {record:direct[0],ambiguous:false};
 const continuity=exact.filter(r=>{const a=r.sourceFacts?.checkIn?.slice(0,10),b=r.sourceFacts?.checkOut?.slice(0,10),c=guest.checkIn?.slice(0,10),d=guest.checkOut?.slice(0,10);return Boolean(a&&b&&c&&d&&a<=d&&c<=b);});
 return {record:continuity.length===1?continuity[0]:undefined,ambiguous:direct.length>1||continuity.length>1};
}

export function birthdaySourceInput(guest:BirthdaySourceGuest,record:GuestMomentRecord|undefined,source:{current:boolean;observedAt:string;evidenceRef:string},now:string):BirthdayActivationInput {
 const same=record?.guestID===guest.guestID&&record?.birthdayDate===guest.birthdayDate;
 const stored=same?record?.sourceFacts?.birthdayDiscovery:undefined;
 // A saved birthday fact establishes "known by", not necessarily first discovery.
 // That suffices for an actionable obligation, never for retrospective late-discovery claims.
 const recorded=same&&record?.createdAt&&Date.parse(record.createdAt)>0?record.createdAt:null;
 const knownAt=recorded&&Date.parse(recorded)<=Date.parse(source.observedAt)?recorded:source.observedAt;
 const discovery:BirthdayDiscovery|undefined=stored||(guest.guestID&&guest.birthdayDate?{guestIdentity:guest.guestID,stayIdentity:record?.reservationID||guest.reservationID,birthdayDate:guest.birthdayDate,firstKnownAt:knownAt,evidenceRef:recorded?`guest-moment:${record!.key}:created`:source.evidenceRef,firstDiscoveryEstablished:false}:undefined);
 const status=guest.status.toLowerCase().replace(/[ -]/g,"_");
 const checkIn=guest.checkIn?.slice(0,10),checkOut=guest.checkOut?.slice(0,10),date=birthdayCalendarDate(now);
 const precise=(v:string|null)=>v&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v)?v:null;
 const checkedOut=status==="checked_out";
 const stayConfirmed=Boolean(checkIn&&checkOut&&guest.birthdayDate&&checkIn<=guest.birthdayDate&&guest.birthdayDate<=checkOut&&(!checkedOut||precise(guest.checkOut)));
 return {now,birthdayDate:guest.birthdayDate,guestIdentity:guest.guestID,stayIdentity:record?.reservationID||guest.reservationID,sourceCurrent:source.current,stayConfirmed,available:status==="checked_in"&&Boolean(checkIn&&checkOut&&checkIn<=date&&date<=checkOut),wasAvailable:Boolean(same&&record?.sourceFacts?.status==="checked_in"&&Date.parse(record.sourceFacts.capturedAt)<=Date.parse(`${guest.birthdayDate}T23:59:59-06:00`)),discovery,checkedInAt:precise(guest.checkIn),checkedOutAt:checkedOut?precise(guest.checkOut):null,planAuthorized:record?.status==="AUTHORIZED"||record?.status==="COMPLETED",planDeadline:record?.decision?.readyBy,completion:record?.completion?.disposition,recognitionRecorded:record?.completion?.recognitionRecorded,preference:record?.completion?.preference,mandatoryPlanActionsComplete:record?.completion?.mandatoryPlanActionsComplete};
}

export function evaluateBirthdaySources(guests:readonly BirthdaySourceGuest[],records:readonly GuestMomentRecord[],source:{current:boolean;observedAt:string;evidenceRef:string},now:string){
 const population:BirthdaySourceGuest[]=[];
 for(const guest of [...guests].sort((a,b)=>(a.checkIn||"").localeCompare(b.checkIn||"")||a.reservationID.localeCompare(b.reservationID))){
  const previous=population.find(p=>guest.guestID&&p.guestID===guest.guestID&&p.birthdayDate===guest.birthdayDate&&p.reservationID!==guest.reservationID&&p.checkIn&&p.checkOut&&guest.checkIn&&guest.checkOut&&p.checkIn.slice(0,10)<=guest.checkOut.slice(0,10)&&guest.checkIn.slice(0,10)<=p.checkOut.slice(0,10));
  if(!previous){population.push({...guest});continue;}
  // The exact same canonical identity on continuous segments is one stay.
  if(guest.checkOut!>previous.checkOut!)previous.checkOut=guest.checkOut;
  if(guest.status==="checked_in")previous.status=guest.status;
 }
 const seen=new Map<string,ReturnType<typeof row>>();
 function row(guest:BirthdaySourceGuest){const match=birthdayMomentForGuest(guest,records),input=birthdaySourceInput(guest,match.record,source,now);if(match.ambiguous)input.guestIdentity=null;return{guest,record:match.record,input,evaluation:evaluateBirthdayActivation(input)};}
 for(const guest of population){const r=row(guest),key=r.evaluation.occurrence||`unresolved:${guest.reservationID}:${guest.guestID||"unknown"}:${guest.birthdayDate}`;const prior=seen.get(key);if(!prior){seen.set(key,r);continue;}if(prior.guest.birthdayDate!==guest.birthdayDate||prior.input.available!==r.input.available){r.input.sourceCurrent=false;r.evaluation=evaluateBirthdayActivation(r.input);seen.set(key,r);}}
 // Historical records remain visible; absence from a current population is not checkout evidence.
 for(const record of records){if(record.celebrationForKey||!record.birthdayDate||[...seen.values()].some(r=>r.record?.key===record.key))continue;const facts=record.sourceFacts;if(!facts)continue;const r=row({...facts,status:facts.status||"unknown"});r.input.sourceCurrent=false;if(record.completion){r.input.sourceCurrent=true;if(record.completion.lateDiscovery){r.input.discovery=record.completion.lateDiscovery.discovery;r.input.checkedOutAt=record.completion.lateDiscovery.actionableWindowEnd;r.input.stayConfirmed=true;}}r.evaluation=evaluateBirthdayActivation(r.input);seen.set(r.evaluation.occurrence||record.key,r);}
 return [...seen.values()];
}
