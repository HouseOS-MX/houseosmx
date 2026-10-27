import {composeDailyBrief,type DailyBriefOperationalView} from '@/domain/daily-brief-operational-view';
import type {PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';

export type FrontDeskDailyBrief={
 audience:'front-desk';date:string;generatedAt:string;sourceSnapshotGeneratedAt:string;
 view:DailyBriefOperationalView;
};

/** Read projection of the existing publication, never a new publication or source pipeline.
 * Do not forward retained operationalView, raw source records, free-text investigations,
 * guest-moment decisions/spend/approval, attribution, or previous publication payloads.
 */
export function frontDeskDailyBrief(brief:PublishedDailyHouseBrief,canViewGuestContext:boolean):FrontDeskDailyBrief{
 const sources=brief.data.operationalSources;
 const guestData=canViewGuestContext?brief.data.guests:null;
 const safe:PublishedDailyHouseBrief={
  version:1,date:brief.date,briefTime:'07:00',generatedAt:brief.generatedAt,sourceSnapshotGeneratedAt:brief.sourceSnapshotGeneratedAt,
  data:{
   today:brief.data.today,turnover:brief.data.turnover,
   guests:guestData?{...guestData,returningGuests:[],birthdayPlanning:{}}:null,
   guestMoments:{},
   programming:brief.data.programming.map(item=>({id:item.id,title:item.title,start:item.start,location:item.location,owner:item.owner,standardTitle:null,departmentWork:[],readiness:item.readiness})),
   coverage:brief.data.coverage,
   exceptions:[],
   operationalSources:sources?{unresolvedOccupants:sources.unresolvedOccupants,unmappedUnits:sources.unmappedUnits,conflictingBeds:sources.conflictingBeds,currentNoShows:{count:sources.currentNoShows.count,owners:[]},coverageIssues:[]}:undefined,
  },
 };
 return{audience:'front-desk',date:brief.date,generatedAt:brief.generatedAt,sourceSnapshotGeneratedAt:brief.sourceSnapshotGeneratedAt,view:composeDailyBrief(safe)};
}
