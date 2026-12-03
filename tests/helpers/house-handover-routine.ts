import {cloudbedsCandidates,stayoverRequirementCandidates} from '@/server/requirement-engine';
import {cloudbedsTurnoverStandardV1,stayoverCleanStandardV2} from '@/config/operations/stayover-bathroom';
import {stayoverConditionSources} from '@/domain/stayover-condition';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import type {RequirementCurrentContext} from '@/domain/requirement-current-demand';

export const handoverDate='2026-12-03';
export const routineContext=(date=handoverDate):RequirementCurrentContext=>({operatingDate:date,source:null,controls:{},tasks:[],rooms:{},guestCases:[],recordedWorkSourceRefs:new Set(),at:date+'T18:00:00Z'});
export function routineRequirement(kind:'turnover'|'stayover'='turnover',date=handoverDate,unit={roomID:'synthetic-unit-02-1',roomName:'2 - bed 1'}){
 const tools={standards:[cloudbedsTurnoverStandardV1,stayoverCleanStandardV2]};
 const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);if(!mapping.houseRoomId)throw Error('Synthetic fixture requires the real physical mapping');
 if(kind==='turnover')return cloudbedsCandidates({id:`turnover-${date}-${unit.roomID}`,kind:'TURNOVER',ownerFunction:'Cleaning',workReleased:true,roomOccupied:false,roomBlocked:false,houseRoomId:mapping.houseRoomId,houseRoomNumber:2,bedNumber:1,...unit,reservationID:'synthetic-reservation',guestName:'Synthetic fixture',units:1,priority:'SAME_DAY_ARRIVAL',dueAt:date+'T23:00:00Z',outcome:'Published turnover outcome',sourceObservedAt:date+'T17:00:00Z'} as any,{status:'OPEN',evidence:[]},tools,false)[0];
 const source=stayoverConditionSources([{reservationID:'synthetic-reservation',guestName:'Synthetic fixture',...unit,assignedRooms:[unit],checkIn:'2026-11-30',checkOut:'2026-12-10'}],[{...unit,roomOccupied:true,roomCondition:'dirty',roomBlocked:false,doNotDisturb:false,refusedService:false}],date)[0];
 return stayoverRequirementCandidates(source,tools).find(row=>row.policy.standardId==='std-stayover-clean')!;
}
