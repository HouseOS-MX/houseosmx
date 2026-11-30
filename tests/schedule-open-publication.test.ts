import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {openCoverageFixture,fixtureAcknowledgement,openWeek} from './fixtures/schedule-open-coverage';
import {publishScheduleWeek} from '@/domain/schedule-commands';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {createScheduleSaveRecovery,scheduleSavedMatcher} from '@/lib/schedule-save-recovery';
import {scheduleWeekSnapshot} from '@/domain/schedule-week-reset';
import type {AccessProfile} from '@/config/access/permissions';
const profile:AccessProfile={id:'synthetic',mode:'USER',label:'Synthetic',permissions:'ALL',properties:['8335835769864192']},actor={id:'synthetic',displayName:'Synthetic publisher',userCode:'synthetic'};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-30T18:00:00Z'));});
afterEach(()=>vi.useRealTimers());
it('publishes the 97 confirmed shifts without filling Sunday, changing hours or treating missing coverage as complete',()=>{
 const before=openCoverageFixture(),original=structuredClone(before),ack=fixtureAcknowledgement(before);
 expect(ack.issues).toHaveLength(1);expect(ack.issues[0]).toMatch(/2026-12-06.*Front Desk.*16:00–21:00.*FD Volunteer PM/);
 expect(()=>publishScheduleWeek(before,openWeek,'PUBLISHED',actor.displayName)).toThrow(/requires/);
 const after=publishScheduleWeek(before,openWeek,'PUBLISHED',actor.displayName,ack);
 expect(after.scheduleAssignments).toHaveLength(97);expect(after.scheduleAssignments.map(({status,...row})=>row)).toEqual(before.scheduleAssignments.map(({status,...row})=>row));
 expect(after.scheduleAssignments.every(row=>row.status==='PUBLISHED')).toBe(true);expect(after.schedulePublications![openWeek]).toMatchObject({publishedBy:actor.displayName,publishedAt:'2026-11-30T18:00:00.000Z',openCoverage:ack});
 expect(fixtureAcknowledgement(after)).toEqual(ack);expect(after.scheduleTemplateWeeks![0].published).toBe(true);
 for(const key of Object.keys(before).filter(key=>!key.startsWith('schedule')))expect(after[key as keyof typeof before]).toEqual(before[key as keyof typeof before]);
 expect(before).toEqual(original);
 expect(sharedToolsDenial(before,after,profile,actor)).toMatch(/reviewed Schedule publication/);
 expect(sharedToolsDenial(before,after,profile,actor,undefined,undefined,false,{week:openWeek,openCoverage:ack})).toBeNull();
});
it.each(['inactive','overlap','invalid time','missing identity'] as const)('never acknowledges away %s assignment integrity',kind=>{
 const state=openCoverageFixture(),ack=fixtureAcknowledgement(state),row=state.scheduleAssignments[0];
 if(kind==='inactive')state.people.find(person=>person.id===row.personId)!.active=false;
 if(kind==='overlap')state.scheduleAssignments.push({...row,id:'duplicate'});
 if(kind==='invalid time')row.start='TBD';
 if(kind==='missing identity')row.personId='missing';
 expect(()=>publishScheduleWeek(state,openWeek,'PUBLISHED',actor.displayName,ack)).toThrow();
});
it.each([{version:1,issues:[]},{version:1,issues:['wrong gap']},{version:2,issues:[]},{version:1,issues:[],all:true},null])('rejects stale or forged review proof %j',proof=>{
 const state=openCoverageFixture();expect(()=>publishScheduleWeek(state,openWeek,'PUBLISHED',actor.displayName,proof as never)).toThrow();
});
it('confirms only the exact full published week, including acknowledgement, canonical time and frozen definition',()=>{
 const before=openCoverageFixture(),ack=fixtureAcknowledgement(before),body={mode:'PUBLISH',week:openWeek,expectedWeek:scheduleWeekSnapshot(before,openWeek),openCoverage:ack},after=publishScheduleWeek(before,openWeek,'PUBLISHED',actor.displayName,ack),match=scheduleSavedMatcher(before,body);
 expect(match(after,null)).toBe(true);
 for(const broken of [{...after,scheduleAssignments:after.scheduleAssignments.slice(1)},{...after,scheduleAssignments:[...after.scheduleAssignments,{...after.scheduleAssignments[0],id:'extra'}]},{...after,schedulePublications:{[openWeek]:{...after.schedulePublications![openWeek],openCoverage:undefined}}},{...after,scheduleTemplateWeeks:before.scheduleTemplateWeeks},{...after,schedulePublications:{[openWeek]:{...after.schedulePublications![openWeek],publishedBy:undefined}}}])expect(match(broken,null)).toBe(false);
});
it('recovers a lost publication reply by one canonical GET without a second write or invented original audit receipt',async()=>{
 const before=openCoverageFixture(),ack=fixtureAcknowledgement(before),after=publishScheduleWeek(before,openWeek,'PUBLISHED',actor.displayName,ack),feedback:unknown[]=[],accept=vi.fn();
 const request=vi.fn().mockRejectedValueOnce(Error('lost reply')).mockResolvedValueOnce(Response.json({scope:'tools',revision:8,state:after,updatedAt:'2026-11-30T18:00:00Z',updatedBy:actor.displayName}));
 await createScheduleSaveRecovery().save({body:{mode:'PUBLISH',week:openWeek,expectedWeek:scheduleWeekSnapshot(before,openWeek),openCoverage:ack},before,revision:7,isCurrent:()=>true,accept,feedback:value=>feedback.push(value),request});
 expect(request).toHaveBeenCalledTimes(2);expect(request.mock.calls.filter(call=>call[1]?.method==='PATCH')).toHaveLength(1);expect(accept).toHaveBeenCalled();expect(feedback.at(-1)).toMatchObject({phase:'CONFIRMED',recovered:true,message:expect.stringContaining('audit receipt were not recovered')});
});
