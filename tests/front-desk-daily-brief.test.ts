import {describe,expect,it} from 'vitest';
import {frontDeskDailyBrief} from '@/domain/front-desk-daily-brief';
import type {PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';

export function publication():PublishedDailyHouseBrief{return{
 version:1,date:'2026-10-27',briefTime:'07:00',generatedAt:'2026-10-27T13:00:00Z',sourceSnapshotGeneratedAt:'2026-10-27T12:59:00Z',
 operationalView:{version:1,sections:[{title:'Confidential',paragraphs:['PRIVATE_MANAGEMENT_NARRATIVE']}],successConditions:[],commitments:[]},
 publicationHistory:[{revision:1,republishedAt:'2026-10-27T13:00:00Z',republishedBy:'PRIVATE_ACTOR',brief:{} as any}],
 data:{today:{counts:{inHouseGuests:37,arrivalUnits:9,departureUnits:12,vacantDirtyUnits:3}} as any,turnover:{ok:true,date:'2026-10-27',scheduledUnits:12,plannedUnits:12,releasedUnits:2,pendingDepartureUnits:10,extendedUnits:0},
 guests:{ok:true,date:'2026-10-27',birthdayHorizonDays:7,upcomingBirthdays:[{guestName:'Synthetic Birthday',birthdayInDays:1,checkIn:'2026-10-25',checkOut:'2026-10-30',reservationID:'PRIVATE_RESERVATION',guestID:'PRIVATE_GUEST'}],returningGuests:[{guestName:'PRIVATE_RETURNING'}],nationalities:{countries:[],representedGuests:0,unknownGuests:37,totalGuests:37},birthdayPlanning:{private:{companions:['PRIVATE_COMPANION']}},guestDataCoverage:{expectedGuests:37,dobKnown:30,dobUnknown:7,dobCoverageStatus:'AVAILABLE'}} as any,
 guestMoments:{private:{kind:'BIRTHDAY',guestName:'PRIVATE_MOMENT',decision:{plan:'PRIVATE_PLAN',estimatedSpendMxn:9999,approvalId:'PRIVATE_APPROVAL'},observations:[{note:'PRIVATE_INVESTIGATION'}]}} as any,
 programming:[{id:'synthetic-event',title:'Synthetic Music',start:'20:00',location:'Rooftop',owner:'Synthetic Lead',standardTitle:null,departmentWork:[{department:'PRIVATE_DEPARTMENT',task:'PRIVATE_TASK'}]}],
 coverage:[],exceptions:[{id:'private',kind:'SIGNAL',title:'Private allegation',summary:'PRIVATE_SIGNAL_TEXT',owner:'PRIVATE_EMPLOYEE',deadline:null}],
 operationalSources:{unresolvedOccupants:2,conflictingBeds:['12-3'],currentNoShows:{count:1,owners:['PRIVATE_CASE_ACTOR']},coverageIssues:['PRIVATE_COVERAGE_NOTE']},
 },
};}

describe('Front Desk retained Daily Brief projection',()=>{
 it('reuses canonical operating counts, programming and publication identity without mutation',()=>{const brief=publication(),before=JSON.stringify(brief),view=frontDeskDailyBrief(brief,true);expect(view.date).toBe(brief.date);expect(view.generatedAt).toBe(brief.generatedAt);expect(JSON.stringify(view)).toContain('37 guests in house, 9 scheduled arrivals and 12 scheduled departures');expect(JSON.stringify(view)).toContain('Synthetic Music');expect(JSON.stringify(brief)).toBe(before);});
 it('never serializes management source records, financial approvals, raw investigations or history',()=>{const view=frontDeskDailyBrief(publication(),true),text=JSON.stringify(view);expect(text).not.toContain('PRIVATE_');expect(text).not.toMatch(/estimatedSpendMxn|publicationHistory|humanAttribution|reservationID|guestID|departmentWork/);expect(Object.keys(view).sort()).toEqual(['audience','date','generatedAt','sourceSnapshotGeneratedAt','view']);});
 it('includes birthday operating information only with existing guest permissions',()=>{expect(JSON.stringify(frontDeskDailyBrief(publication(),true))).toContain('Synthetic Birthday');expect(JSON.stringify(frontDeskDailyBrief(publication(),false))).not.toContain('Synthetic Birthday');});
 it('never trusts an arbitrary retained operational narrative as a safe frontend projection',()=>{expect(JSON.stringify(frontDeskDailyBrief(publication(),true))).not.toContain('PRIVATE_MANAGEMENT_NARRATIVE');});
});
