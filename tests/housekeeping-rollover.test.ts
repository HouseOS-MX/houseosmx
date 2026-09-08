import {describe,expect,it} from "vitest";
import {carryHousekeepingWorkRecord,includeCarriedHousekeepingWork} from "@/domain/housekeeping-rollover";
import type {CloudbedsWorkItem,CloudbedsWorkQueue,CloudbedsWorkState} from "@/domain/cloudbeds-work";

const item=(id:string):CloudbedsWorkItem=>({id,kind:"TURNOVER",reservationID:"SYNTHETIC",guestName:"Synthetic Guest",roomID:"cb-24-1",roomName:"24 - bed 1",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Verified ready",evidence:"Departure confirmed",houseRoomId:"room-24",houseRoomNumber:24,houseRoomName:"Room 24",mappingConfidence:"EXACT_ID"});
const state=(status:CloudbedsWorkState["status"],id:string,at:string):CloudbedsWorkState=>({status,evidence:[],updatedAt:at,updatedBy:"Synthetic Operator",workItem:item(id)});
const queue:CloudbedsWorkQueue={ok:true,date:"2026-09-08",asOf:"2026-09-08T13:00:00Z",counts:{turnoverItems:0,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover:[],arrivalReadiness:[]};

describe("Housekeeping 07:00 current-work carry",()=>{
 it("carries only already-actioned unfinished work and preserves identity and evidence",()=>{
  const previous={progress:state("IN_PROGRESS","turnover-2026-09-07-cb-24-1","2026-09-08T12:59:00Z"),submitted:{...state("SUBMITTED","turnover-2026-09-07-cb-24-2","2026-09-08T12:58:00Z"),evidence:[{id:"E-1",name:"synthetic.jpg",path:null,contentType:"image/jpeg",size:10,uploadedAt:"2026-09-08T12:58:00Z",uploadedBy:"Synthetic Operator"}]},open:state("OPEN","turnover-2026-09-07-cb-24-3","2026-09-08T12:57:00Z"),verified:state("VERIFIED","turnover-2026-09-07-cb-24-4","2026-09-08T12:56:00Z")};
  const carried=carryHousekeepingWorkRecord(previous,{},"2026-09-07");
  expect(Object.keys(carried)).toEqual(["progress","submitted"]);
  expect(carried.progress.status).toBe("IN_PROGRESS");expect(carried.progress.carriedFromDate).toBe("2026-09-07");
  expect(carried.submitted.evidence.map(x=>x.id)).toEqual(["E-1"]);
  const visible=includeCarriedHousekeepingWork(queue,carried);
  expect(visible.turnover.map(x=>x.id)).toEqual(["turnover-2026-09-07-cb-24-1","turnover-2026-09-07-cb-24-2"]);
  expect(visible.counts.turnoverItems).toBe(2);
 });
 it("does not overwrite a newer target-day state on retry",()=>{
  const previous={same:state("IN_PROGRESS","turnover-old","2026-09-08T12:59:00Z")};
  const current={same:{...state("SUBMITTED","turnover-old","2026-09-08T13:01:00Z"),carriedFromDate:"2026-09-07"}};
  expect(carryHousekeepingWorkRecord(previous,current,"2026-09-07").same.status).toBe("SUBMITTED");
 });
});
