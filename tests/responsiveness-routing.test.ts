import {describe,expect,it} from "vitest";
import {guestMomentsRouteSupported} from "@/components/GuestMomentsBridge";

describe("production responsiveness route boundaries",()=>{
 it("mounts Guest Moments only on surfaces that can render it",()=>{
  expect(["/app","/operations/bar","/operations/guest-care"].every(guestMomentsRouteSupported)).toBe(true);
  expect(["/operations/overview","/operations/automation","/operations/rooms","/operations/events","/tools/schedule"].some(guestMomentsRouteSupported)).toBe(false);
 });
});
