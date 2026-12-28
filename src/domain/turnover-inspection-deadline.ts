import {apapacho} from '@/config/properties/apapacho';
import type {HouseScoreInput} from './house-day-score';
import {requirementTimestamp} from './requirement-timestamp';
import {DORM_STANDARD,PRIVATE_ROOM_STANDARD,turnoverAcceptanceRecord} from './turnover-acceptance';

// Independent of the reoccupation report. A PMS checkout segment alone may
// be an extension and cannot establish when a bed was released for cleaning.
export type InspectionRelease={
  roomID:string;workId:string;houseRoomId:string;bedNumber:number|null;
  releasedAt:string;occupiedAt?:string;inProgress?:true;
};
export type InspectionReleases={asOf:string;rows:InspectionRelease[];incomplete?:boolean};
const {inspection,checkin}=apapacho.operatingRhythm;
export const inspectionDeadline=(date:string)=>Date.parse(requirementTimestamp(checkin,date));
export const inspectionStart=(date:string)=>Date.parse(requirementTimestamp('07:00',date));

export function validInspectionReleases(value:unknown,date:string):value is InspectionReleases{
  const data=value as InspectionReleases;
  const start=inspectionStart(date),end=start+86400000;
  const observed=Date.parse(data?.asOf);
  if(!(observed>=start&&observed<end)||!Array.isArray(data.rows)||
    data.incomplete!==undefined&&typeof data.incomplete!=='boolean')return false;
  const ids=new Set<string>(),beds=new Set<string>();
  return data.rows.every(r=>{
    const room=apapacho.rooms.find(room=>room.id===r?.houseRoomId);
    if(!room||!r.roomID?.trim()||r.workId!=='turnover-'+date+'-'+r.roomID||
       (room.kind==='PRIVATE'?r.bedNumber!==null:!Number.isSafeInteger(r.bedNumber)||Number(r.bedNumber)<=0))return false;
    const bed=r.houseRoomId+'-'+r.bedNumber;
    if(ids.has(r.roomID)||beds.has(bed))return false;
    ids.add(r.roomID);beds.add(bed);
    const released=Date.parse(r.releasedAt),occupied=Date.parse(r.occupiedAt??'');
    return released>=start&&released<=observed&&(!('inProgress' in r)||r.inProgress===true)&&
      (r.occupiedAt===undefined||occupied>released&&occupied<=observed);
  });
}

function locations(rows:InspectionRelease[]){
  const names=rows.slice(0,4).map(r=>'Room '+Number(r.houseRoomId.slice(5))+(r.bedNumber?' Bed '+r.bedNumber:''));
  return names.join(', ')+(rows.length>4?' +'+(rows.length-4)+' more':'');
}

export function inspectionScore(date:string,at:number,releases:InspectionReleases,events:Record<string,unknown>[]):HouseScoreInput{
  const base={area:'Operations' as const,key:'inspections',label:'Turnover inspections'};
  const byWork=new Map(releases.rows.map(r=>[r.workId,r]));
  const passes=new Map<string,number>();
  for(const event of events){
    const row=byWork.get(String(event.workId));
    if(!row||row.roomID!==event.roomID)continue;
    const pass=turnoverAcceptanceRecord({verifiedAt:event.verifiedAt,verifiedBy:event.verifier,
      criteria:event.acceptanceCriteria,standard:event.acceptanceStandard});
    if(!pass||event.status!=='VERIFIED'||event.houseRoomId!==row.houseRoomId||
      (row.bedNumber===null?pass.standard===DORM_STANDARD:pass.standard===PRIVATE_ROOM_STANDARD)||
      !Number.isFinite(Date.parse(pass.verifiedAt)))throw Error('Inspection receipt unconfirmed');
    const verified=Date.parse(pass.verifiedAt);
    // During rollout an exact, previously open turnover may already have
    // been verified. This exception never applies to re-releases or moves.
    const from=row.inProgress?inspectionStart(date):Date.parse(row.releasedAt);
    if(verified>=from&&verified<=at)
      passes.set(row.workId,Math.min(passes.get(row.workId)??Infinity,verified));
  }
  const cutoff=inspectionDeadline(date),close=inspectionStart(date)+86400000-1;
  let due=0,passed=0;
  const pending:InspectionRelease[]=[],missed:InspectionRelease[]=[];
  for(const row of releases.rows){
    const limit=Date.parse(row.releasedAt)<=cutoff?cutoff:close;
    const deadline=row.occupiedAt?Math.min(limit,Date.parse(row.occupiedAt)):limit;
    const onTime=(passes.get(row.workId)??Infinity)<=deadline;
    if(onTime)passed++;
    if(at>=deadline){due++;if(!onTime)missed.push(row);}
    else if(!onTime)pending.push(row);
  }
  if(releases.incomplete&&!missed.length)return {...base,credit:'UNCONFIRMED',detail:'Turnover coverage incomplete'};
  if(!releases.rows.length)return {...base,credit:'NA',detail:'No confirmed turnovers released today'};
  const met=due-missed.length;
  const warning=pending.length&&at<cutoff&&at>=Date.parse(requirementTimestamp(inspection,date));
  const parts=[
    due?met+'/'+due+' due inspections on time':passed+'/'+releases.rows.length+' inspected',
    missed.length?missed.length+' missed · '+locations(missed):'',
    releases.incomplete?'Coverage incomplete':'',
    pending.length?(warning?'Warning · ':'')+pending.length+' due by '+(at<cutoff?checkin:'07:00 close')+' or earlier use · '+locations(pending):'',
    !pending.length&&!due?'Due by '+(at<cutoff?checkin:'07:00 close')+' or earlier use':''
  ];
  return {...base,detail:parts.filter(Boolean).join(' · '),
    ...(due?{credit:met/due,units:{missed:missed.length}}:{credit:'PENDING' as const})};
}
