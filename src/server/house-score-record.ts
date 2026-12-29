import {houseDayScore,HOUSE_SCORE_START,type HouseDayScore,type HouseScoreInput} from '@/domain/house-day-score';
import {STAFF_OVERVIEW_PROPERTY as property} from '@/domain/staff-overview';
import {operatingDateFor} from '@/domain/operating-day';
import {getSharedDocumentsRaw,type SharedDocument} from './house-store';

export const scoreScope=(date:string)=>'house-score-v1:'+property+':'+date;
export const scoreWriter='SYSTEM · House daily score';
export const scoreBoundary=(date:string)=>Date.parse(date+'T07:00:00-06:00')+86400000;
export const grace=10*60_000;
export type ScoreRecord={version:1|2|3|4;property:string;score:HouseDayScore;legacyMaintenance?:HouseScoreInput;birthdayClose?:{met:number;total:number}};
// Older writers also validate the previous observation before they can save.
// Keep their v1 checksum readable across a rollback. A single set of inputs
// backs all calculations. Receipts prior to v3 retain their original marks.
// Older builds ignore the additional fixed-rule checksum during rollback.
export function storedScoreRecord(record:ScoreRecord){
  const {legacyMaintenance,...base}=record;
  let score=record.score;
  // A rollback must still be able to read and close the original v1–4 receipt.
  // Keep the new counts separate from the strict historical units schema.
  let repairRule;
  if(legacyMaintenance){
    const maintenance=score.items.find(row=>row.key==='maintenance');
    if(!maintenance||record.version!==4)throw Error('Missing repair check');
    repairRule={normal:maintenance.units?.normal??0,credit:maintenance.credit,detail:maintenance.detail,
      lost:maintenance.lost,percent:score.percent};
    score=houseDayScore(score.date,score.asOf,score.status,score.items.map(row=>
      row.key==='maintenance'?legacyMaintenance:row),4);
  }
  if(record.version===1)return record;
  if(record.version===3||record.version===4){
    if(score.formula!==record.version)throw Error('Missing fixed score');
    const compatible=houseDayScore(score.date,score.asOf,score.status,score.items,1);
    const live=score.status==='LIVE'?{livePercent:houseDayScore(score.date,score.asOf,'LIVE',score.items,2).percent}:{};
    // Keep the v3 checksum valid for the previous production reader. A new
    // reader verifies the same inputs again under the operating-day rule.
    const fixedPercent=record.version===4?houseDayScore(score.date,score.asOf,score.status,score.items,3).percent:score.percent;
    const service=record.version===4?{serviceFormula:4 as const,servicePercent:score.percent}:{};
    return {...base,version:1 as const,...live,formula:3 as const,fixedPercent,...service,score:compatible,...(repairRule?{repairRule}:{})};
  }
  if(score.status!=='LIVE')throw Error('Only live scores can use the reminder rule');
  return {...record,version:1 as const,livePercent:score.percent,
    score:houseDayScore(score.date,score.asOf,'LIVE',score.items,1)};
}
const expected:Record<HouseScoreInput['area'],string[]>={
  'Rooms':['occupancy'],Bar:['sales','opening','closing'],'Front Desk':['dob','followUp','birthday'],
  Activities:['preflight','execution'],
  Operations:['walkthrough','morningHuddle','afternoonHuddle','housekeeping','handover','inspections','maintenance','exceptions']
};
const size=Object.values(expected).flat().length;

// A score has no user-writable shared scope. Check the property, date, producer,
// unique inputs and the recomputed result before exposing any stored score.
export function readScoreRecord(doc:SharedDocument|null|undefined,date:string):ScoreRecord|null{
  const record=doc?.state as (ScoreRecord & {livePercent?:number|null;formula?:3;fixedPercent?:number|null;serviceFormula?:4;servicePercent?:number|null;
    repairRule?:{normal:number;credit:HouseScoreInput['credit'];detail:string;lost:number;percent:number|null}})|undefined;
  const score=record?.score;
  if(doc?.scope!==scoreScope(date)||doc.updatedBy!==scoreWriter||record?.property!==property||
    score?.date!==date||!['LIVE','CLOSED'].includes(score.status)||
    record.version!==1||(record.formula!==undefined&&record.formula!==3)||
    (record.formula===3)!==(record.fixedPercent!==undefined)||
    (record.serviceFormula!==undefined&&(record.serviceFormula!==4||record.formula!==3))||
    (record.serviceFormula===4)!==(record.servicePercent!==undefined)||
    (record.livePercent!==undefined&&score.status!=='LIVE')||
    !Number.isFinite(Date.parse(score.asOf))||operatingDateFor(new Date(score.asOf))!==date||
    !Array.isArray(score.items)||score.items.length!==size)return null;
  try{
    const inputs=score.items.map(({area,key,label,detail,credit,preflightCount,units})=>{
      if(!Object.hasOwn(expected,area)||!expected[area].includes(key)||typeof detail!=='string'||typeof label!=='string'||
         (typeof credit!=='number'&&!['NA','PENDING','UNCONFIRMED'].includes(credit)))throw Error('Malformed check');
      if(preflightCount!==undefined&&(!['preflight','birthday'].includes(key)||
         !Number.isSafeInteger(preflightCount)||preflightCount<1))throw Error('Malformed preflight count');
      if(units!==undefined&&(!units||typeof credit!=='number'||!Number.isSafeInteger(units.missed)||units.missed<0||
        Object.keys(units).some(k=>!['missed','critical','reminder','due'].includes(k))))throw Error('Malformed deduction');
      return {area,key,label,detail,credit,...(preflightCount?{preflightCount}:{}),...(units?{units}:{})};
    });
    // A prior live observation must verify under the rule that produced it.
    let checked=houseDayScore(date,score.asOf,score.status,inputs,1);
    if(checked.percent!==score.percent||checked.partial!==score.partial)return null;
    if(record.livePercent!==undefined){
      checked=houseDayScore(date,score.asOf,'LIVE',inputs);
      if(checked.percent!==record.livePercent)return null;
    }
    if(record.formula===3){
      checked=houseDayScore(date,score.asOf,score.status,inputs,3);
      if(checked.percent!==record.fixedPercent)return null;
    }
    if(record.serviceFormula===4){
      checked=houseDayScore(date,score.asOf,score.status,inputs,4);
      if(checked.percent!==record.servicePercent)return null;
    }
    let legacyMaintenance:HouseScoreInput|undefined;
    if(record.repairRule!==undefined){
      const rule=record.repairRule;
      if(!rule||checked.formula!==4||!Number.isSafeInteger(rule.normal)||rule.normal<0||
        typeof rule.detail!=='string'||rule.detail.length>250)return null;
      const prior=inputs.find(item=>item.key==='maintenance');
      if(!prior)return null;
      const missed=prior.units?.missed??0,critical=prior.units?.critical??0;
      const total=missed+critical+rule.normal;
      if(total?rule.credit!==0:!['PENDING','NA','UNCONFIRMED'].includes(String(rule.credit)))return null;
      if(rule.credit==='PENDING'&&score.status!=='LIVE')return null;
      const repair:HouseScoreInput={area:'Operations',key:'maintenance',label:'Overdue repairs',
        credit:rule.credit,detail:rule.detail,...(total?{units:{missed,critical,...(rule.normal?{normal:rule.normal}:{})}}:{})};
      checked=houseDayScore(date,score.asOf,score.status,inputs.map(row=>row===prior?repair:row),4);
      if(checked.percent!==rule.percent||checked.items.find(t=>t.key==='maintenance')?.lost!==rule.lost)return null;
      legacyMaintenance=prior;
    }
    const b=record.birthdayClose;
    if(b!==undefined&&(!b||score.status!=='LIVE'||!Number.isSafeInteger(b.met)||!Number.isSafeInteger(b.total)||
       b.met<0||b.total<=b.met))return null;
    return {version:checked.formula??(record.livePercent===undefined?1:2),property,score:checked,...(legacyMaintenance?{legacyMaintenance}:{}),...(b?{birthdayClose:{met:b.met,total:b.total}}:{})};
  }catch{return null;}
}

type ReportRights={moments?:boolean;manager:boolean;inspections:boolean};
export async function closedScores(dates:string[],now:Date,rights:ReportRights){
  const days=dates.filter(date=>date>=HOUSE_SCORE_START&&scoreBoundary(date)<=now.getTime());
  if(!days.length)return [];
  const docs=await getSharedDocumentsRaw(days.map(scoreScope));
  return days.flatMap(date=>{
    const row=readScoreRecord(docs.get(scoreScope(date)),date);
    if(row?.score.status!=='CLOSED')return [];
    const items=row.score.items.filter(item=>item.key==='birthday'?rights.moments:
      item.key==='inspections'?rights.inspections:item.area!=='Operations'||rights.manager);
    // Keep the shared House percentage. Suppress the whole Operations measure
    // when the reader cannot see all its inputs, so its score never inflates.
    if(!rights.manager||!rights.inspections){
      return [{...row.score,partial:true,items:items.filter(i=>i.area!=='Operations')}];
    }
    return [{...row.score,items}];
  });
}
