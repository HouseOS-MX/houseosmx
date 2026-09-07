import {describe,it,expect} from "vitest";
import {legacySourceInstant,requirementTimestamp} from "@/domain/requirement-timestamp";
describe("Requirement timestamp boundary",()=>{
 it.each([["01:30 PM","2026-09-07T19:30:00.000Z"],["12:00 AM","2026-09-07T06:00:00.000Z"],["12:00 PM","2026-09-07T18:00:00.000Z"],["23:59","2026-09-08T05:59:00.000Z"],["00:01","2026-09-07T06:01:00.000Z"]])("anchors %s to the property date",(clock,expected)=>expect(requirementTimestamp(clock,"2026-09-07")).toBe(expected));
 it("uses the original local date across UTC midnight and later retries",()=>{const id=`GI-${Date.parse("2026-09-08T05:30:00Z")}`,anchor=legacySourceInstant(id);expect(requirementTimestamp("11:30 PM",anchor)).toBe("2026-09-08T05:30:00.000Z");expect(legacySourceInstant(id)).toBe(anchor);});
 it("preserves an absolute timestamp",()=>expect(requirementTimestamp("2026-09-07T23:15:00-06:00")).toBe("2026-09-07T23:15:00-06:00"));
 it("anchors a missing time without inventing a different day",()=>{expect(requirementTimestamp(undefined,"2026-09-07")).toBe("2026-09-07T06:00:00.000Z");expect(requirementTimestamp(undefined,"2026-09-08T05:30:00Z")).toBe("2026-09-08T05:30:00.000Z");});
 it.each(["25:00","00:30 PM","13:30 AM","12:61","garbage","2026-02-30","2026-02-30T10:00:00Z"])("fails closed for %s",value=>expect(()=>requirementTimestamp(value,"2026-09-07")).toThrow());
 it("requires a date for a time-only value and does not trust arbitrary IDs",()=>{expect(()=>requirementTimestamp("01:30 PM")).toThrow();expect(()=>requirementTimestamp(undefined)).toThrow();expect(legacySourceInstant("1788204637852")).toBeUndefined();});
 it("honors historical property timezone rules",()=>expect(requirementTimestamp("13:30","2021-07-01")).toBe("2021-07-01T18:30:00.000Z"));
});
