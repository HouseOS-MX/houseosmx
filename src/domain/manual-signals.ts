import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import type {HumanActorAttribution} from '@/domain/human-attribution';

export const SIGNAL_PROPERTY='8335835769864192';
export const MANUAL_PREFIX='manual-review:';
export type SignalStatus='WATCHING'|'ACTIVE'|'RESOLVED'|'DISMISSED';
export type ReviewSource={platform:string;text:string;score:number|null;scoreScale:number|null;stayMonth:string|null;url:string|null;publicationDate:string|null;publicationVerified:boolean};
export type SignalIssue={title:string;standardId:string;evidence:string;responsibleFunction:string;nextAction:string;followUpDate:string|null;severity:'INFO'|'WATCH'|'ATTENTION'|'CRITICAL'};
export type SignalUpdate={signalId:string;expectedRevision:number;status:SignalStatus;note:string;actionTaken:string;verificationEvidence:string;verified:boolean;reason:string;nextAction:string;followUpDate:string|null;responsibleFunction?:string};
export type ManualCommand={operationId:string;action:'REGISTER';source:ReviewSource;issues:SignalIssue[]}|({operationId:string;action:'UPDATE'}&SignalUpdate);
export type SignalAuthority={read:boolean;create:boolean;manage:boolean};
export class ManualSignalError extends Error{constructor(message:string,public status=400){super(message);}}
export function signalAuthority(role:string,profile:AccessProfile|null):SignalAuthority{
 const operations=Boolean(profile&&hasPropertyAccess(profile,SIGNAL_PROPERTY)&&hasPermission(profile,'OPERATIONS_VIEW'));
 const owner=operations&&role==='Owner'&&Boolean(profile&&hasPermission(profile,'SYSTEM_CONFIG_EDIT')&&hasPermission(profile,'SYSTEM_AUDIT_VIEW'));
 const manager=operations&&['General Manager','Operations Manager'].includes(role)&&Boolean(profile&&hasPermission(profile,'SYSTEM_AUDIT_VIEW')&&hasPermission(profile,'GUEST_FOLLOWUP_RESOLVE'));
 return {read:owner||manager,create:owner,manage:owner||manager};
}
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw new ManualSignalError('A signal command is required.');return v as Record<string,unknown>;};
const text=(v:unknown,label:string,max=4000,required=true)=>{if(v!==undefined&&v!==null&&typeof v!=='string')throw new ManualSignalError(label+' must be text.');const s=String(v??'').trim();if((required&&!s)||s.length>max)throw new ManualSignalError(label+' is required and must fit within '+max+' characters.');return s;};
export const uuid=(v:unknown,label:string)=>{const s=text(v,label,36);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s))throw new ManualSignalError(label+' must be a UUID.');return s;};
function date(v:unknown,label:string){const s=text(v,label,10,false);if(!s)return null;const d=new Date(s+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw new ManualSignalError(label+' must be a real calendar date.');return s;}
export function parseManualCommand(input:unknown):ManualCommand{
 const r=record(input),operationId=uuid(r.operationId,'Operation ID');
 if(r.propertyId!==undefined&&r.propertyId!==SIGNAL_PROPERTY)throw new ManualSignalError('Only Apapacho is available.',403);
 if(r.action==='REGISTER'){
  const s=record(r.source),platform=text(s.platform,'Source platform',80),url=text(s.url,'Review URL',2000,false)||null;
  text(s.text,'Original source evidence',20000);const sourceText=s.text as string;
  if(url){try{if(!['https:','http:'].includes(new URL(url).protocol))throw Error();}catch{throw new ManualSignalError('Review URL must use HTTP or HTTPS.');}}
  if(s.score!==null&&s.score!==undefined&&s.score!==''&&typeof s.score!=='number')throw new ManualSignalError('Review score must be a number or unknown.');
  const score=s.score===null||s.score===undefined||s.score===''?null:Number(s.score),scoreScale=score===null?null:Number(s.scoreScale??10);
  if(score!==null&&(!Number.isFinite(score)||!Number.isFinite(scoreScale)||Number(scoreScale)<=0||Number(scoreScale)>100||score<0||score>Number(scoreScale)))throw new ManualSignalError('Review score must be within its stated scale.');
  const stayMonth=text(s.stayMonth,'Guest stay month',7,false)||null;if(stayMonth&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(stayMonth))throw new ManualSignalError('Guest stay month must use YYYY-MM.');
  const publicationDate=date(s.publicationDate,'Publication date');if(publicationDate&&s.publicationVerified!==true)throw new ManualSignalError('A publication date can be recorded only when verified.');
  const source:ReviewSource={platform,text:sourceText,score,scoreScale,stayMonth,url,publicationDate,publicationVerified:publicationDate!==null};
  if(!Array.isArray(r.issues)||r.issues.length<1||r.issues.length>10)throw new ManualSignalError('Record between one and ten issues from this source.');
  const issues=r.issues.map(v=>{const i=record(v),evidence=text(i.evidence,'Exact issue evidence',10000);if(!source.text.includes(evidence))throw new ManualSignalError('Issue evidence must be an exact excerpt of the retained source.');const severity=String(i.severity||'ATTENTION');if(!['INFO','WATCH','ATTENTION','CRITICAL'].includes(severity))throw new ManualSignalError('Invalid signal severity.');return {title:text(i.title,'Title',160),standardId:uuid(i.standardId,'Existing Standard'),evidence,responsibleFunction:text(i.responsibleFunction,'Responsible function',160),nextAction:text(i.nextAction,'Next required action'),followUpDate:date(i.followUpDate,'Follow-up date'),severity} as SignalIssue;});
  return {operationId,action:'REGISTER',source,issues};
 }
 if(r.action!=='UPDATE')throw new ManualSignalError('Unknown signal action.');
 const status=String(r.status) as SignalStatus;if(!['WATCHING','ACTIVE','RESOLVED','DISMISSED'].includes(status))throw new ManualSignalError('Invalid signal status.');
 if(!Number.isSafeInteger(r.expectedRevision)||Number(r.expectedRevision)<1)throw new ManualSignalError('A current signal revision is required.');
 return {operationId,action:'UPDATE',signalId:uuid(r.signalId,'Signal ID'),expectedRevision:Number(r.expectedRevision),status,note:text(r.note,'Investigation / update note'),actionTaken:text(r.actionTaken,'Corrective action',4000,false),verificationEvidence:text(r.verificationEvidence,'Verification evidence',4000,false),verified:r.verified===true,reason:text(r.reason,'Closure / reopening reason',4000,false),nextAction:text(r.nextAction,'Next required action'),followUpDate:date(r.followUpDate,'Follow-up date'),...(r.responsibleFunction===undefined?{}:{responsibleFunction:text(r.responsibleFunction,'Responsible function',160)})};
}
export type ManualActor=HumanActorAttribution&{capability:'OWNER'|'MANAGER'};
