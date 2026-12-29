import {periodDays,shiftServiceDate} from './reporting-period';
import type {HouseDayScore} from './house-day-score';
import type {CalendarEvent,EventPlan} from './tools';
import type {AccessProfile} from '@/config/access/permissions';

export type LearningRange = {from:string; to:string};
export type LearningContext = {
  scores:()=>Promise<HouseDayScore[]>;
  programme:()=>Promise<{calendarEvents:CalendarEvent[];eventPlans:EventPlan[]}>;
  current:LearningRange; previous:LearningRange; profile:AccessProfile; now:Date; today:string;
};
export type LearningLink = {label:string; href:string};
export type LearningItem = {
  title:string;
  value?:string;
  prior?:string;
  detail?:string;
  action?:string;
  tone?:'review'|'good'|'neutral';
  evidence?:string[];
  links?:LearningLink[];
};
export type LearningParts = {
  recurring:LearningItem[]; commercial:LearningItem[]; operational:LearningItem[];
  improvements:LearningItem[]; standards:LearningItem[];
};

export type LearningPeriod = 'week'|'month';
export type LearningReport = {
  ok:true; current:LearningRange; previous:LearningRange;
  period:LearningPeriod; asOf:string; parts:LearningParts; canExport:boolean;
};
export const learningSections = {
  recurring:'Recurring problems', commercial:'Commercial lessons', operational:'Operational lessons',
  improvements:'Improvements', standards:'Standards'
} as const;
export type LearningSection = keyof LearningParts;
export const sectionKeys = Object.keys(learningSections) as LearningSection[];

export function learningRanges(period:LearningPeriod,date:string,today:string){
  const last=shiftServiceDate(today,-1);
  if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||shiftServiceDate(date,0)!==date)
    throw Error('Choose a valid date.');
  if(period==='week'&&date<=last){
    return {current:{from:shiftServiceDate(date,-6),to:date},previous:{from:shiftServiceDate(date,-13),to:shiftServiceDate(date,-7)}};
  }
  if(period==='month'){
    const from=date.slice(0,7)+'-01';
    if(from<=last){
      const end=new Date(from+'T12:00Z');
      end.setUTCMonth(end.getUTCMonth()+1,0);
      const fullEnd=end.toISOString().slice(0,10),to=fullEnd<last?fullEnd:last;
      const prevEnd=shiftServiceDate(from,-1),prevStart=prevEnd.slice(0,7)+'-01';
      const matched=shiftServiceDate(prevStart,periodDays(from,to)-1);
      return {current:{from,to},previous:{from:prevStart,to:to===fullEnd||matched>prevEnd?prevEnd:matched}};
    }
  }
  throw Error('Choose a period with at least one completed day.');
}

export const rangeLabel=({from,to}:LearningRange)=>from===to?from:from+' – '+to;
export function learningRows(report:LearningReport){
  return sectionKeys.flatMap(key=>report.parts[key].map(item=>[
    learningSections[key],item.title,item.value??'',item.prior??'',item.detail??'',item.action??''
  ]));
}
// Export the authorized summary only. Never copy raw case, payment or staff records.
export function learningCsv(report:LearningReport){
  const quote=(s:string)=>'"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
  return [['Section','Finding',rangeLabel(report.current),rangeLabel(report.previous),'Details','Next step'],...learningRows(report)]
    .map(row=>row.map(quote).join(',')).join('\r\n');
}
export function learningSummary(report:LearningReport){
  return ['Learning Report · '+rangeLabel(report.current),'Previous · '+rangeLabel(report.previous),
    ...learningRows(report).map(([section,title,value,prior,detail,action])=>
      [section,title,value,prior&&'Previous '+prior,detail,action].filter(Boolean).join(' · '))].join('\n');
}
