import {beforeEach,describe,expect,it,vi} from "vitest";

const store=vi.hoisted(()=>({
 get:vi.fn(),
 save:vi.fn(),
}));

vi.mock("@/server/house-store",()=>({
 getSharedDocument:store.get,
 saveSharedDocument:store.save,
}));

import {cloudbedsCheckinWebhookToken,cloudbedsCheckinWebhookUrl,getCloudbedsCheckInActors,readCloudbedsCheckInTracking,recordCloudbedsCheckedInEvent} from "@/server/cloudbeds-checkin-audit";
import {POST} from "@/app/api/integrations/cloudbeds/checkin-audit/webhook/route";

const checkedIn={
 event:"reservation/status_changed",
 status:"checked_in",
 reservationID:"SYNTHETIC-RESERVATION",
 propertyID:"8335835769864192",
 timestamp:"2026-09-14T16:15:24-06:00",
 actor:{type:"user",id:"SYNTHETIC-ACTOR"},
};

describe("Cloudbeds check-in audit managed persistence",()=>{
 beforeEach(()=>{
  store.get.mockReset();
  store.save.mockReset();
  store.get.mockResolvedValue(null);
  store.save.mockResolvedValue({ok:true,document:{scope:"cloudbeds-checkin-audit-v1",revision:1}});
  process.env.CLOUDBEDS_API_KEY="synthetic-cloudbeds-key";
  process.env.CLOUDBEDS_PROPERTY_ID="8335835769864192";
 });

 it("persists a valid checked-in event through the managed shared store",async()=>{
  await expect(recordCloudbedsCheckedInEvent(checkedIn)).resolves.toBe(true);
  expect(store.get).toHaveBeenCalledWith("cloudbeds-checkin-audit-v1");
  expect(store.save).toHaveBeenCalledOnce();
  expect(store.save.mock.calls[0][0]).toBe("cloudbeds-checkin-audit-v1");
  expect(store.save.mock.calls[0][1]).toMatchObject({events:{"SYNTHETIC-RESERVATION":{
   reservationID:"SYNTHETIC-RESERVATION",
   checkedInAt:"2026-09-14T22:15:24.000Z",
   actorType:"user",
   actorID:"SYNTHETIC-ACTOR",
  }}});
 });

 it("treats an exact replay as idempotent without advancing storage",async()=>{
  store.get.mockResolvedValue({revision:7,state:{events:{"SYNTHETIC-RESERVATION":{
   reservationID:"SYNTHETIC-RESERVATION",propertyID:"8335835769864192",
   checkedInAt:"2026-09-14T22:15:24.000Z",actorType:"user",actorID:"SYNTHETIC-ACTOR",
   receivedAt:"2026-09-14T22:15:25.000Z",
  }}}});
  await expect(recordCloudbedsCheckedInEvent(checkedIn)).resolves.toBe(true);
  expect(store.save).not.toHaveBeenCalled();
 });

 it("re-reads and merges after an optimistic revision conflict",async()=>{
  store.get
   .mockResolvedValueOnce({revision:3,state:{events:{A:{reservationID:"A",checkedInAt:"2026-09-14T20:00:00.000Z",receivedAt:"2026-09-14T20:00:01.000Z"}}}})
   .mockResolvedValueOnce({revision:4,state:{events:{B:{reservationID:"B",checkedInAt:"2026-09-14T21:00:00.000Z",receivedAt:"2026-09-14T21:00:01.000Z"}}}});
  store.save.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true,document:{revision:5}});
  await expect(recordCloudbedsCheckedInEvent(checkedIn)).resolves.toBe(true);
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(store.save.mock.calls[1][1]).toMatchObject({events:{B:{reservationID:"B"},"SYNTHETIC-RESERVATION":{reservationID:"SYNTHETIC-RESERVATION"}}});
 });

 it("fails visibly after repeated managed-store conflicts",async()=>{
  store.save.mockResolvedValue({ok:false});
  await expect(recordCloudbedsCheckedInEvent(checkedIn)).rejects.toThrow("Could not persist Cloudbeds check-in audit event.");
  expect(store.save).toHaveBeenCalledTimes(4);
 });

 it("reads actor attribution from the same managed store",async()=>{
  store.get.mockResolvedValue({state:{events:{"SYNTHETIC-RESERVATION":{
   reservationID:"SYNTHETIC-RESERVATION",propertyID:"8335835769864192",
   checkedInAt:"2026-09-14T22:15:24.000Z",actorType:"system",actorID:null,
   receivedAt:"2026-09-14T22:15:25.000Z",
  }}}});
  await expect(getCloudbedsCheckInActors(["SYNTHETIC-RESERVATION"])).resolves.toMatchObject({
   "SYNTHETIC-RESERVATION":{attribution:"CAPTURED_SYSTEM",actorName:"Cloudbeds system"},
  });
 });

 it("rejects an invalid webhook token without writing",async()=>{
  const request=new Request("https://synthetic.invalid/api/integrations/cloudbeds/checkin-audit/webhook?token=invalid",{method:"POST",body:"{}"});
  expect((await POST(request)).status).toBe(401);
  expect(store.save).not.toHaveBeenCalled();
 });

 it("awaits managed persistence before acknowledging a valid webhook",async()=>{
  const token=cloudbedsCheckinWebhookToken();
  expect(token).toBeTruthy();
  const request=new Request(`https://synthetic.invalid/api/integrations/cloudbeds/checkin-audit/webhook?token=${token}`,{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(checkedIn),
  });
  const response=await POST(request);
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ok:true,recorded:true});
  expect(store.save).toHaveBeenCalledOnce();
 });

 it("returns 500 and records a diagnostic when managed persistence fails",async()=>{
  store.save.mockRejectedValue(new Error("Synthetic managed-store failure."));
  const diagnostic=vi.spyOn(console,"error").mockImplementation(()=>{});
  const token=cloudbedsCheckinWebhookToken();
  const request=new Request(`https://synthetic.invalid/api/integrations/cloudbeds/checkin-audit/webhook?token=${token}`,{
   method:"POST",headers:{"content-type":"application/json","x-vercel-id":"synthetic-request"},body:JSON.stringify(checkedIn),
  });
  const response=await POST(request);
  expect(response.status).toBe(500);
  expect(diagnostic).toHaveBeenCalledWith(expect.stringContaining("Synthetic managed-store failure."));
  expect(diagnostic).toHaveBeenCalledWith(expect.stringContaining("synthetic-request"));
  diagnostic.mockRestore();
 });
});


describe("Read-only check-in tracking status",()=>{
 it.each([true,false])("reads existing subscription without writes (active=%s)",async active=>{
  process.env.CLOUDBEDS_API_KEY="unit-test-only";
  const request=vi.spyOn(globalThis,"fetch").mockResolvedValue(Response.json({data:active?[{event:{entity:"reservation",action:"status_changed"},subscriptionData:{url:cloudbedsCheckinWebhookUrl()}}]:[]}));
  store.save.mockClear();
  expect(await readCloudbedsCheckInTracking()).toEqual({status:active?"ACTIVE":"UNAVAILABLE"});
  expect(request).toHaveBeenCalledTimes(1);expect(String(request.mock.calls[0][0])).toContain("getWebhooks");expect(request.mock.calls[0][1]?.method).toBeUndefined();expect(store.save).not.toHaveBeenCalled();request.mockRestore();
 });
 it("shows unavailable on provider failure without creating a webhook",async()=>{
  process.env.CLOUDBEDS_API_KEY="unit-test-only";const request=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("offline"));
  expect(await readCloudbedsCheckInTracking()).toEqual({status:"UNAVAILABLE"});expect(request).toHaveBeenCalledTimes(1);request.mockRestore();
 });
});
