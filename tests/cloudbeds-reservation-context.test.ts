import {describe,expect,it} from "vitest";
import {normalizeReservationDetails,normalizeReservationNotes} from "@/server/cloudbeds-reservation-context";
describe("Cloudbeds reservation context",()=>{
 it("normalizes requirements and custom fields without inventing values",()=>{const result=normalizeReservationDetails({data:{reservation:{guestRequirements:[{name:"Bed","value":"Lower bunk"}],customFields:[{name:"Celebration",value:"Birthday"}]}}});expect(result.guestRequirements).toEqual(["Bed: Lower bunk"]);expect(result.customFields).toEqual([{name:"Celebration",value:"Birthday"}])});
 it("normalizes reservation notes",()=>{expect(normalizeReservationNotes({data:[{reservationNote:"Late arrival after midnight"},{note:"Allergic to feathers"}]})).toEqual(["Late arrival after midnight","Allergic to feathers"])});
});
