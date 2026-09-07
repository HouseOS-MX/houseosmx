import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn(),queue:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.get,saveSharedDocuments:mocks.save}));
vi.mock("@/server/requirement-engine",()=>({getRequirementQueue:mocks.queue}));
import {createGuestCase,actOnGuestCase} from "@/server/guest-case-service";
const user={id:"staff-1",userCode:"01",displayName:"Reception",role:"Reception",active:true,createdAt:"2026-09-05T00:00:00Z"};
const input={guest:"Guest A",reservationID:"res-a",category:"Noise",severity:"medium" as const,detail:"Noise in sleeping area",guestOwner:"Reception",opsOwner:"Reception"};
beforeEach(()=>{vi.clearAllMocks();mocks.get.mockResolvedValue({revision:4,state:{guestCases:[],rooms:{},roomControls:{}}});mocks.save.mockResolvedValue({ok:true,documents:[]});mocks.queue.mockResolvedValue([]);});
describe("guest case and semantic history atomicity",()=>{
 it("commits the created case with its authenticated event in one transaction",async()=>{
  const result=await createGuestCase(input,user);const [writes,actor,events]=mocks.save.mock.calls[0];expect(writes[0].state.guestCases[0].id).toBe(result.id);expect(events[0].entityId).toBe(result.id);expect(events[0].payload.actorUserId).toBe(user.id);expect(actor).toBe(user.displayName);
 });
 it("does not claim successful care when its event transaction fails",async()=>{mocks.save.mockRejectedValue(new Error("history insert failed"));await expect(createGuestCase(input,user)).rejects.toThrow(/history insert/);expect(mocks.queue).not.toHaveBeenCalled();});
 it("reports a projection outage without disguising the accepted durable operation as failed",async()=>{mocks.queue.mockRejectedValue(new Error("projection down"));const result=await createGuestCase(input,user);expect(result).toHaveProperty("projectionWarning");expect(mocks.save).toHaveBeenCalledTimes(1);});
 it("does not write or journal an invalid case transition",async()=>{await expect(actOnGuestCase("not-present",{type:"START_CARE"},user)).rejects.toThrow(/not found/);expect(mocks.save).not.toHaveBeenCalled();});
});
