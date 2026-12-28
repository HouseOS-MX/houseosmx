import type {GuestCase} from './types';
import type {GuestMomentRecord} from './guest-moments';
import {caseReportDay,guestCasesReport} from './guest-case-report';
import {turnoverAcceptanceRecord} from './turnover-acceptance';
import {BAR_REPORT_PROPERTY} from './bar-performance-access';

type Fraction={met:number;total:number};
export type GuestExperience={
  inspections:(Fraction & {dates:string[]})|null;
  cases:{recovery:Fraction;reopened:number;followUp:Fraction|null}|null;
  birthdays:(Fraction & {declined:number;pending:number;late:number})|null;
};
const clock=(s:unknown)=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;

// Read-only evidence. Never pass case notes, history, guest names or employee identities to the client.
export function serviceCases(cases:GuestCase[],dates:string[]):GuestExperience['cases']{
  if(!dates.length)return null;
  const eligible=cases.filter(c=>['Complaint','Guest complaint'].includes(c.category)&&!c.noShow&&!c.conduct&&!c.cleaningObstruction&&!c.commissioningDisposition);
  const report=guestCasesReport(eligible,{startDate:dates[0],endDate:dates.at(-1)!,status:'ALL'},BAR_REPORT_PROPERTY);
  if(report.unplaced||report.undatedClosures)return null;
  const closed=report.rows.filter(c=>c.closed?.at&&dates.includes(caseReportDay(c.closed.at)));
  const recovery={met:closed.filter(c=>c.outcome==='RECOVERED'&&c.disposition!=='HANDLED_AT_DESK').length,total:closed.length};
  const reopened=report.rows.filter(c=>c.activity.some(e=>e.kind==='Reopened')).length;
  return {recovery,reopened,followUp:timeliness(eligible.filter(c=>!('propertyId' in c)||c.propertyId==null||c.propertyId===BAR_REPORT_PROPERTY),dates)};
}

// Use each original promise, even after a later attempt replaces the deadline.
export function dueFollowUps(cases:GuestCase[],start:number,end:number){
  return timeliness(cases.filter(c=>['Complaint','Guest complaint'].includes(c.category)&&!c.noShow&&!c.conduct&&
    !c.cleaningObstruction&&!c.commissioningDisposition&&(!('propertyId' in c)||c.propertyId==null||c.propertyId===BAR_REPORT_PROPERTY)),[],{start,end});
}
function timeliness(cases:GuestCase[],dates:string[],window?:{start:number;end:number}):Fraction|null{
  let met=0,total=0;
  for(const c of cases){
    let due:string|undefined;
    const record=(at?:string)=>{
      if(due&&(window?clock(due)>=window.start&&clock(due)<=window.end:dates.includes(caseReportDay(due)))){
        total++;
        if(at&&clock(at)<=clock(due))met++;
      }
    };
    let tracked=false;
    for(const entry of c.lifecycleHistory??[]){
      if(entry.action!=='MARK_OPERATIONAL_RESTORED'&&entry.action!=='COMPLETE_FOLLOW_UP')continue;
      let action;
      try{action=JSON.parse(entry.request)}catch{return null}
      if(action?.type!==entry.action||!Number.isFinite(clock(entry.at)))return null;
      if(entry.action==='COMPLETE_FOLLOW_UP'&&!due)return null;
      if(entry.action==='MARK_OPERATIONAL_RESTORED'&&due)return null;
      record(entry.at);
      tracked=true;
      due=entry.action==='MARK_OPERATIONAL_RESTORED'?action.followUpDue:action.outcome==='NOT_RECOVERED'?action.nextFollowUpDue:undefined;
      if((entry.action==='MARK_OPERATIONAL_RESTORED'||action.outcome==='NOT_RECOVERED')&&!Number.isFinite(clock(due)))return null;
    }
    if(!tracked&&c.followUpDue){
      if(!Number.isFinite(clock(c.followUpDue)))return null;
      due=c.followUpDue;
      if(c.followUpStatus==='COMPLETED'){
        if(!Number.isFinite(clock(c.guestOutcomeAt)))return null;
        record(c.guestOutcomeAt);
        continue;
      }
    }
    if(c.followUpStatus==='DUE'&&!due)return null;
    record();
  }
  return {met,total};
}

export function birthdayCare(records:GuestMomentRecord[],dates:string[]):GuestExperience['birthdays']{
  if(!dates.length)return null;
  let met=0,total=0,declined=0,pending=0,late=0;
  for(const r of records){
    if(r.kind!=='BIRTHDAY'||r.celebrationForKey||!r.birthdayDate||!dates.includes(r.birthdayDate))continue;
    if('propertyId' in r&&r.propertyId!==BAR_REPORT_PROPERTY)continue;
    if(r.status==='LATE_DISCOVERY'){late++;continue}
    if(r.status==='PREFERS_NO_ATTENTION'&&r.completion?.disposition===r.status){declined++;met++}
    else if(r.status==='COMPLETED'&&r.completion?.disposition===r.status)met++;
    else if(r.status!=='MISSED'){pending++;continue}
    total++;
  }
  return {met,total,declined,pending,late};
}

type Observed={roomID:string;workId:string;occupiedAt?:string};
export function readiness(history:Map<string,Observed[]>,events:Record<string,unknown>[],now:Date):GuestExperience['inspections']{
  const passes=new Map<string,number>();
  const key=(room:unknown,work:unknown)=>JSON.stringify([room,work]);
  for(const e of events){
    const pass=turnoverAcceptanceRecord({verifiedAt:e.verifiedAt,verifiedBy:e.verifier,criteria:e.acceptanceCriteria,standard:e.acceptanceStandard});
    if(!pass||e.status!=='VERIFIED'||!e.roomID||!e.workId||!Number.isFinite(clock(pass.verifiedAt)))return null;
    const id=key(e.roomID,e.workId);
    passes.set(id,Math.min(passes.get(id)??Infinity,clock(pass.verifiedAt)));
  }
  const firstSeen=new Map<string,number>();
  for(const [date,rows] of history){
    // After midnight the PMS can already list tomorrow's work alongside tonight's
    // occupied bed. Only the turnover for this operating day belongs in this bucket.
    for(const r of rows){
      if(!r.roomID||!r.workId)return null;
      if(r.occupiedAt==null)continue;
      const at=clock(r.occupiedAt),id=key(r.roomID,r.workId);
      if(!Number.isFinite(at)||at>now.getTime())return null;
      if(!r.workId.startsWith('turnover-'+date+'-')){
        const calendarDate=caseReportDay(r.occupiedAt);
        if(calendarDate!==date&&r.workId.startsWith('turnover-'+calendarDate+'-')&&
          rows.some(v=>v.roomID===r.roomID&&v.occupiedAt&&v.workId.startsWith('turnover-'+date+'-')))continue;
        return null;
      }
      firstSeen.set(id,Math.min(firstSeen.get(id)??Infinity,at));
    }
  }
  const total=firstSeen.size;
  let met=0;
  for(const [id,at] of firstSeen)if((passes.get(id)??Infinity)<=at)met++;
  return history.size?{met,total,dates:[...history.keys()]}:null;
}

export function reviewSpread(rows:{ratings?:number[];count:number|null}[]){
  if(!rows.length||rows.some(r=>r.count===null||r.count!==(r.ratings?.length??0)))return null;
  const marks=rows.flatMap(r=>r.ratings??[]);
  return {total:marks.length,excellent:marks.filter(n=>n>=9).length,poor:marks.filter(n=>n<8).length};
}
