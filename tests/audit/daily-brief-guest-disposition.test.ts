import {describe,it,expect} from "vitest";
import {activeBriefBirthdays} from "../../src/domain/daily-brief-guest-moments";
import {guestMomentKey,normalizeGuestMomentState} from "../../src/domain/guest-moments";
const date="2026-09-06",guest={reservationID:"synthetic-stay",guestID:"synthetic-guest",guestName:"Fictional Guest",birthdayDate:date,birthdayInDays:0,checkIn:"2026-09-05",checkOut:"2026-09-08"};
const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName);
describe("morning brief final dispositions",()=>{
 it.each(["COMPLETED","PREFERS_NO_ATTENTION","MISSED"])("does not reassign %s records from either PMS or retained history",status=>{
  const records=normalizeGuestMomentState({[key]:{...guest,kind:"BIRTHDAY",status,observations:[],operatingDate:date}});
  expect(activeBriefBirthdays(date,[guest],records)).toEqual([]);
  expect(activeBriefBirthdays(date,[],records)).toEqual([]);
 });
 it("retains an unfinished birthday and an unrecorded current guest",()=>{
  const records=normalizeGuestMomentState({[key]:{...guest,kind:"BIRTHDAY",status:"OBSERVING",observations:[],operatingDate:date}});
  expect(activeBriefBirthdays(date,[],records)).toHaveLength(1);
  expect(activeBriefBirthdays(date,[guest],{})).toEqual([guest]);
 });
});
