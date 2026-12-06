import {describe,expect,it} from 'vitest';
import {withConfirmedOccupancy,roomMoveClearedFromPanel} from '@/domain/reoccupied-room-moves';
import {buildDeeperHouseReadModel} from '@/server/deeper-house';
import {controlQueueFromRequirements} from '@/server/control-engine';
import type {Requirement} from '@/domain/requirement';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';

const date='2026-12-05',at=date+'T20:00:00Z',propertyId='8335835769864192',bed='45635199205558-3',other='45635199205558-1';
const move='FD-AUTO-MOVE-R1-'+bed+'-'+date;
const row:Requirement={id:'old-move',key:'old-move',source:'GUEST',sourceRef:move,propertyId,guestCaseId:move,
  subjectType:'GUEST_CASE',subjectId:move,roomId:'room-5',observation:'Room move',requiredOutcome:'Turnover',priority:'HIGH',
  status:'OPEN',ownerFunction:'Reception',policy:{source:'PUBLISHED_STANDARD',standardId:'std-frontdesk-room-move-turnover',evidencePolicy:[],verificationPolicy:'INDEPENDENT',independentVerification:true,deadlinePolicy:'NONE',escalationPolicy:[]},
  evidenceIds:[],createdAt:date+'T19:10:00Z',updatedAt:at};
function snapshot(ids:string[]=[bed],occupied=true){
  return {date,asOf:at,property:{id:propertyId},counts:{housekeepingAvailable:true},activity:{inHouseUnits:ids.length,inHouseUnitIds:ids},
    housekeeping:[{roomID:bed,roomName:'5 - bed 4',roomOccupied:occupied,occupancyState:occupied?'OCCUPIED':'VACANT'}]} as CloudbedsTodaySnapshot;
}
const observe=(input:CloudbedsTodaySnapshot,previous:Record<string,string>={})=>withConfirmedOccupancy(previous,input,Date.parse(at),300000);
describe('Deeper House reoccupied move reminders',()=>{
  it('clears only the old vacated bed in both the panel and alert counts, retaining history through another checkout',()=>{
    const sibling={...row,id:'bed-2',sourceRef:move.replace(bed,other),subjectId:move.replace(bed,other)};
    const rows=[row,sibling];
    const queue=controlQueueFromRequirements(rows,{asOf:at});
    const history=observe(snapshot());
    for(const evidence of [history,observe(snapshot([],false),history)]){
      const model=buildDeeperHouseReadModel(queue,rows,[],{},{},rows,evidence);
      expect(model.requirements.map(r=>r.requirementId)).toEqual(['bed-2']);
      expect(model.requirementPopulation.total).toBe(1);
      expect(model.metrics.atRisk).toBe(1);
      expect(model.attentionSummary.atRisk).toBe(0); // Existing Housekeeping alert pause.
      expect(row.status).toBe('OPEN');
    }
    expect(roomMoveClearedFromPanel({...row,createdAt:at},history,at)).toBe(false);
    expect(roomMoveClearedFromPanel({...row,policy:{...row.policy,guestCaseReopenedAt:at}},history,at)).toBe(false);
  });
  it('requires a current single in-house segment and matching physical occupancy on that exact unit',()=>{
    for(const input of [snapshot([]),snapshot([other]),snapshot([bed,bed]),snapshot([bed],false),
      {...snapshot(),asOf:date+'T18:00:00Z'},{...snapshot(),asOf:'bad'},{...snapshot(),property:{id:'other',name:'other'}},
      {...snapshot(),housekeeping:[...snapshot().housekeeping,...snapshot().housekeeping]},
      {...snapshot(),activity:undefined}])expect(observe(input)).toEqual({});
    expect(observe(snapshot(),{[bed]:'2026-12-05T20:01:00Z'})).toEqual({[bed]:'2026-12-05T20:01:00Z'});
  });
  it('recognizes the Cleaning move occurrence without suppressing a later checkout or the destination',()=>{
    const work:Requirement={...row,source:'CLOUDBEDS',subjectType:'ROOM',subjectId:'room-5',policy:{...row.policy,standardId:'std-cloudbeds-turnover'},
      sourceRef:`turnover-${date}-${bed}:move:room-move:${date}:R1:${bed}>${other}`};
    expect(roomMoveClearedFromPanel(work,observe(snapshot()),at)).toBe(true);
    expect(roomMoveClearedFromPanel({...work,sourceRef:work.sourceRef.replace(bed+'>',other+'>')},observe(snapshot()),at)).toBe(false);
    expect(roomMoveClearedFromPanel({...work,sourceRef:work.sourceRef.split(':move:')[0]},observe(snapshot()),at)).toBe(false);
  });
});
