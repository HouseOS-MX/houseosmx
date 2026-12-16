import {describe,expect,it} from 'vitest';
import {closedDayPicture,guestDayDomain,guestDaySource} from '@/server/overview-closed-day';
import {closedGuestCounts} from '@/domain/cloudbeds-activity';
import {priorMoneyDate,moneyCalendarDate} from '@/domain/overview-money';
import type {CanonicalResult} from '@/server/canonical-data';

const date='2026-12-15',property='synthetic';
function rows(at='2026-12-16T06:00:00Z'){
 const map=new Map<string,CanonicalResult<unknown>>();
 function add(domain:string,source:string,data:unknown){
  map.set(domain,{data,sync:{domain,scope:'canonical:'+property+':'+domain,source,syncedAt:at,serviceDate:date,revision:1,attempts:1,freshness:'LIVE',ageMs:0}});
 }
 add('reporting-'+date,'CLOUDBEDS_REPORTING',{date,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{occupancyPct:92.24,totalRevenue:123456}});
 add(guestDayDomain(date),guestDaySource,{date,propertyId:property,guests:103,arrivals:0,departures:38});
 return map;
}
describe('Yesterday on House Overview',()=>{
 it.each(['06:00:00','12:59:59','13:00:00','23:59:59'])('uses one calendar day at %s UTC',clock=>{
  const now=new Date('2026-12-16T'+clock+'Z');
  const day=priorMoneyDate(moneyCalendarDate(now.getTime()));
  const section=closedDayPicture(day,property,rows(),now);
  expect(section.state).toBe('CURRENT');
  expect(section.data?.metrics?.map(r=>r.value)).toEqual(['92.24%','103','0','38']);
  expect(section.data?.metrics?.[0].assessment.status).toBe('GREEN');
  expect(JSON.stringify(section)).not.toContain('123456');
 });
 it('does not present a stale or unrelated day as final',()=>{
  const now=new Date('2026-12-16T12:59:00Z');
  for(const input of [rows('2026-12-16T05:59:59Z'),rows('2026-12-17T06:00:00Z'),null]){
   expect(closedDayPicture(date,property,input,now).state).toBe('UNAVAILABLE');
  }
  expect(closedDayPicture(date,'other',rows(),now).data?.guests).toBeNull();
  expect(closedDayPicture('2026-12-16',property,rows(),now).data?.occupancyPct).toBeNull();
  const missing=rows();missing.delete(guestDayDomain(date));
  expect(closedDayPicture(date,property,missing,now)).toMatchObject({state:'INCOMPLETE',data:{occupancyPct:92.24,guests:null}});
 });
 it('counts completed room stays once, including guests who checked out since midnight',()=>{
  const stay={roomCheckIn:date,roomCheckOut:'2026-12-16',roomStatus:'checked_out',reservationRoomID:1,adults:1,children:1};
  const rooms=[stay,stay,{...stay,reservationRoomID:2,roomStatus:'not_checked_in'},
   {...stay,reservationRoomID:3,roomCheckIn:'2026-12-13',roomCheckOut:date,children:0},
   {...stay,reservationRoomID:4,roomCheckIn:'2026-12-12',roomStatus:'in_house'}];
  expect(closedGuestCounts(date,[{reservationID:'one',rooms},{reservationID:'two',rooms,status:'canceled'}])).toEqual({guests:4,arrivals:2,departures:1});
  expect(()=>closedGuestCounts(date,[{reservationID:'one',rooms:[{...stay,adults:null}]}])).toThrow();
 });
});
