import {apapacho} from '@/config/properties/apapacho';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {HOUSE_TIME_ZONE,operatingDateFor} from '@/domain/operating-day';
import {shiftServiceDate} from '@/domain/reporting-period';
import {inspectionProperty,type InspectionReport} from '@/domain/bed-inspection-report';
import {turnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import {readBedInspectionEvents} from './binding-store';
import {inspectionHistoryScope,type Observation} from './turnover-inspection-history';
import {getSharedDocument,getSharedDocumentsRaw} from './house-store';

const clock=new Intl.DateTimeFormat('en-GB',{timeZone:HOUSE_TIME_ZONE,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
type Unit={roomID:string;roomName:string};
type Saved=Record<string,unknown>;
function location(id:string,roomId:unknown,units:Unit[]){
  const room=apapacho.rooms.find(r=>r.id===roomId);
  const hits=units.filter(u=>u.roomID===id&&typeof u.roomName==='string');
  const mapping=hits.length===1?mapCloudbedsUnit(id,hits[0].roomName):null;
  if(!room)return 'Room unconfirmed';
  const prefix=room.id.slice(5).padStart(2,'0')+' · '+room.name;
  if(room.kind==='PRIVATE')return prefix;
  const bed=mapping&&mapping.houseRoomId===room.id&&mapping.bedNumber;
  return prefix+(bed?' · Bed '+bed:' · Bed unconfirmed');
}
export function inspectionReport(dates:string[],events:Saved[],units:Unit[],now:Date,history?:Map<string,Observation[]>|null):InspectionReport{
  const passes=new Map<string,number>();
  const days:InspectionReport['days']=dates.map(date=>({date,rows:[]}));
  const seen=new Set<string>();
  for(const e of events){
    const pass=turnoverAcceptanceRecord({verifiedAt:e.verifiedAt,verifiedBy:e.verifier,criteria:e.acceptanceCriteria,standard:e.acceptanceStandard});
    if(!pass||e.status!=='VERIFIED'||typeof e.roomID!=='string'||!e.roomID||typeof e.workId!=='string')throw Error('Incomplete inspection record');
    const stamp=new Date(pass.verifiedAt);
    if(!Number.isFinite(stamp.getTime()))throw Error('Invalid inspection time');
    const proofKey=JSON.stringify([e.roomID,e.workId]);
    passes.set(proofKey,Math.min(passes.get(proofKey)??Infinity,stamp.getTime()));
    const operatingDay=operatingDateFor(stamp);
    const day=days.find(d=>d.date===operatingDay);
    const key=JSON.stringify([e.roomID,e.workId,stamp.getTime()]);
    if(!day||stamp>now||seen.has(key))continue;
    seen.add(key);
    const time=clock.format(stamp);
    day.rows.push({time,unit:location(e.roomID,e.houseRoomId,units),verifier:pass.verifiedBy,checks:pass.criteria.length,nextMorning:time<'07:00:00'});
  }
  for(const day of days)day.rows.sort((a,b)=>Number(a.nextMorning)-Number(b.nextMorning)||a.time.localeCompare(b.time)||a.unit.localeCompare(b.unit));
  for(const day of days){
    if(history===null){day.missing=null;continue;}
    const observations=history?.get(day.date);
    if(!observations)continue;
    const gaps=new Set<string>();
    for(const row of observations){
      if(!row.occupiedAt||!(Date.parse(row.occupiedAt)<=now.getTime()))continue;
      const verified=passes.get(JSON.stringify([row.roomID,row.workId]));
      if(verified===undefined||verified>Date.parse(row.occupiedAt))gaps.add(row.label);
    }
    day.missing=[...gaps].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
  }
  return {asOf:clock.format(now),days:days.reverse()};
}
export async function readBedInspections(dates:string[],now:Date){
  // Bound the event scan by indexed write time, then group by the actual verification time in CDMX.
  const [events,inventory,history]=await Promise.all([
    readBedInspectionEvents(dates[0]+'T00:00:00.000Z',shiftServiceDate(dates[dates.length-1],2)+'T00:00:00.000Z'),
    getSharedDocument('canonical:'+inspectionProperty+':pms-today'),
    getSharedDocumentsRaw(dates.map(inspectionHistoryScope)).then(docs=>{
      const history=new Map<string,Observation[]>();
      for(const date of dates){
        const doc=docs.get(inspectionHistoryScope(date));
        if(!doc)continue;
        const rows=(doc.state as {rows:Observation[]}).rows;
        if(!Array.isArray(rows)||rows.some(r=>typeof r?.label!=='string'||!r.roomID||!r.workId))throw Error('Invalid occupancy history');
        history.set(date,rows);
      }
      return history;
    }).catch(()=>null)
  ]);
  const units=(inventory?.state as {data?:{housekeeping?:Unit[]}}|undefined)?.data?.housekeeping;
  return inspectionReport(dates,events,Array.isArray(units)?units:[],now,history);
}
