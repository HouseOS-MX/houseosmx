import {cloudbedsCandidates,stayoverRequirementCandidates} from '@/server/requirement-engine';
import {cloudbedsTurnoverStandardV1,stayoverCleanStandardV2} from '@/config/operations/stayover-bathroom';
import {stayoverConditionSources} from '@/domain/stayover-condition';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import type {RequirementCurrentContext} from '@/domain/requirement-current-demand';
import type {GuestCase} from '@/domain/types';
import {newNoShowCaseControl,noShowObservationDetail} from '@/domain/front-desk-no-show';

export const handoverDate='2026-12-03';
export const routineContext=(date=handoverDate):RequirementCurrentContext=>({operatingDate:date,source:null,controls:{},tasks:[],rooms:{},guestCases:[],recordedWorkSourceRefs:new Set(),at:date+'T18:00:00Z'});
export function automaticNoShowInRoom(roomId:string,date=handoverDate):GuestCase{
 const control=newNoShowCaseControl({reservationID:'SYNTHETIC',guestName:'Synthetic arrival',detectionKind:'OVERDUE_NON_ARRIVAL',path:'MULTI_NIGHT',nights:5,checkIn:'2026-12-01',checkOut:'2026-12-06',sourceStatus:'confirmed',operatingDate:date,observedAt:date+'T17:00:00Z'});
 return{id:'FD-AUTO-NOSHOW-SYNTHETIC',reservationID:'SYNTHETIC',category:'No-show',immediateAction:'AUTO_DETECTED · No-show',detail:noShowObservationDetail(control),status:'OPEN',guest:'Synthetic arrival',time:date+'T17:00:00Z',severity:'medium',guestOwner:'Reception',opsOwner:'Reception',roomId,followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',blockedUnitIds:[],noShow:control};
}
export function automaticMoveInRoom(roomId:string,unitId='123-57',date=handoverDate):GuestCase{
 return{id:`FD-AUTO-MOVE-SYNTHETIC-${unitId}-${date}`,reservationID:'SYNTHETIC',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',detail:'Cloudbeds assignment moved from 2 - bed 2 to 9 - bed 1. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',status:'OPEN',guest:'Synthetic guest',time:date+'T17:00:00Z',severity:'medium',guestOwner:'Reception',opsOwner:'Cleaning',roomId,followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',operationalOutcome:'UNCONFIRMED',blockedUnitIds:[unitId]};
}
export function routineRequirement(kind:'turnover'|'stayover'='turnover',date=handoverDate,unit={roomID:'synthetic-unit-02-1',roomName:'2 - bed 1'}){
 const tools={standards:[cloudbedsTurnoverStandardV1,stayoverCleanStandardV2]};
 const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);if(!mapping.houseRoomId)throw Error('Synthetic fixture requires the real physical mapping');
 if(kind==='turnover')return cloudbedsCandidates({id:`turnover-${date}-${unit.roomID}`,kind:'TURNOVER',ownerFunction:'Cleaning',workReleased:true,roomOccupied:false,roomBlocked:false,houseRoomId:mapping.houseRoomId,houseRoomNumber:2,bedNumber:1,...unit,reservationID:'synthetic-reservation',guestName:'Synthetic fixture',units:1,priority:'SAME_DAY_ARRIVAL',dueAt:date+'T23:00:00Z',outcome:'Published turnover outcome',sourceObservedAt:date+'T17:00:00Z'} as any,{status:'OPEN',evidence:[]},tools,false)[0];
 const source=stayoverConditionSources([{reservationID:'synthetic-reservation',guestName:'Synthetic fixture',...unit,assignedRooms:[unit],checkIn:'2026-11-30',checkOut:'2026-12-10'}],[{...unit,roomOccupied:true,roomCondition:'dirty',roomBlocked:false,doNotDisturb:false,refusedService:false}],date)[0];
 return stayoverRequirementCandidates(source,tools).find(row=>row.policy.standardId==='std-stayover-clean')!;
}
