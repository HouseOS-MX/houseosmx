import type {ActivityRecurrenceSeries,ToolsState} from './tools';
import {generateRecurringActivities,mexicoCityClock,recurrenceError,saveRecurringSeries,upgradeRecurringSeriesStandard,type RecurrenceClock} from './activity-recurrence';

export type ActivityRecurrenceCommand={action:'SAVE'|'CREATE';series:ActivityRecurrenceSeries}|{action:'REFRESH';seriesId:string}|{action:'UPGRADE';seriesId:string;standardId:string};
export type RecurrenceReceipt={created:number;updated:number;archived:number;auditWarning?:string};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const text=(value:unknown)=>typeof value==='string'&&value.length>0&&value.length<=500;

/** Same canonical generator and horizon, executed against the current document.
 * The browser sends intent, never copies of every historical Event Plan. */
export function applyActivityRecurrenceCommand(state:ToolsState,input:unknown,actor:string,clock:RecurrenceClock=mexicoCityClock()){
 const command=object(input),keys=Object.keys(command).sort().join(',');
 if((command.action==='SAVE'||command.action==='CREATE')&&keys==='action,series'){
  const row=object(command.series);
  const allowed=new Set(['id','activityKey','title','titleCorrected','frequency','weekday','startDate','endDate','active','skippedDates','activityStandardId','activityStandardVersion','generatedThrough','createdAt','createdBy','updatedAt','updatedBy','lastStandardUpgradeAt','lastStandardUpgradeBy','previousActivityStandardId','previousActivityStandardVersion','humanAttribution','creationIntent']);
  if(Object.keys(row).some(key=>!allowed.has(key))||!['id','activityKey','title','startDate','activityStandardId'].every(key=>text(row[key]))||row.frequency!=='WEEKLY'||!Number.isInteger(row.weekday)||typeof row.active!=='boolean'||!Number.isInteger(row.activityStandardVersion)||!Array.isArray(row.skippedDates)||row.skippedDates.length>366||!row.skippedDates.every(text)||row.endDate!==undefined&&typeof row.endDate!=='string')throw Error('Invalid recurring Activity command. Nothing was saved.');
  const prior=state.activityRecurrenceSeries?.find(series=>series.id===row.id);
  const creationIntent=JSON.stringify([row.activityKey,row.title,row.frequency,row.weekday,row.startDate,row.endDate||null,row.active,[...row.skippedDates].sort(),row.activityStandardId,row.activityStandardVersion]);
  if(prior&&command.action==='CREATE'){
   if(prior.createdBy!==actor||prior.creationIntent!==creationIntent)throw Error('This submission already identifies another weekly series. Review the saved series.');
   return {state,created:0,updated:0,archived:0};
  }
  if(prior&&(prior.activityKey!==row.activityKey||prior.activityStandardId!==row.activityStandardId||prior.activityStandardVersion!==row.activityStandardVersion))throw Error('Use Apply newer Standard for an explicit version upgrade. Nothing was saved.');
  const series:ActivityRecurrenceSeries={...prior,...(command.action==='CREATE'?{creationIntent}:{}),id:row.id as string,activityKey:row.activityKey as string,title:prior?.titleCorrected?prior.title:row.title as string,frequency:'WEEKLY',weekday:row.weekday as number,startDate:row.startDate as string,endDate:row.endDate as string|undefined,active:row.active,skippedDates:row.skippedDates as string[],activityStandardId:row.activityStandardId as string,activityStandardVersion:row.activityStandardVersion as number,createdAt:prior?.createdAt||clock.iso,createdBy:prior?.createdBy||actor,updatedAt:clock.iso,updatedBy:actor};
  const invalid=recurrenceError(series);if(invalid)throw Error(invalid);
  return saveRecurringSeries(state,series,clock);
 }
 if(command.action==='REFRESH'&&keys==='action,seriesId'&&text(command.seriesId))return generateRecurringActivities(state,command.seriesId as string,clock);
 if(command.action==='UPGRADE'&&keys==='action,seriesId,standardId'&&text(command.seriesId)&&text(command.standardId))return upgradeRecurringSeriesStandard(state,command.seriesId as string,command.standardId as string,actor,clock);
 throw Error('Invalid recurring Activity command. Nothing was saved.');
}
