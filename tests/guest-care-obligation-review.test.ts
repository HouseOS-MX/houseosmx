import {describe,expect,it} from "vitest";
import {guestCareQueues} from "@/domain/guest-care-obligation-review";
import type {GuestCase} from "@/domain/types";

const row=(id:string,status:GuestCase["status"],time:string):GuestCase=>({id,time,guest:"Synthetic Guest",category:"Service",severity:"medium",detail:"Synthetic only",guestOwner:"Reception",opsOwner:"Reception",status});

describe("Guest Care obligation-review separation",()=>{
 it("keeps active work separate from terminal historical cases needing review",()=>{
  const active=row("ACTIVE","FOLLOW_UP_PENDING","2026-09-08T10:00:00Z");
  const review=row("REVIEW","RESOLVED","03:27 AM");
  const completed=row("COMPLETE","RESOLVED","2026-09-07T10:00:00Z");
  const source=[active,review,completed],projection=guestCareQueues(source);
  expect(projection.active.map(x=>x.id)).toEqual(["ACTIVE"]);
  expect(projection.needsObligationReview.map(x=>x.id)).toEqual(["REVIEW"]);
  expect(projection.completed.map(x=>x.id)).toEqual(["COMPLETE"]);
  expect(source.map(x=>x.status)).toEqual(["FOLLOW_UP_PENDING","RESOLVED","RESOLVED"]);
 });
});
