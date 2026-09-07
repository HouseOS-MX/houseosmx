import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn(),pulse:vi.fn(),evidence:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.get,saveSharedDocuments:mocks.save}));
vi.mock("@/server/cloudbeds-finance",()=>({getCloudbedsFinancialPulse:mocks.pulse}));
vi.mock("@/server/evidence-store",()=>({storeEvidence:mocks.evidence}));
import {submitFrontDeskClosing} from "@/server/front-desk-closing";
const date="2026-09-05",taskId=`frontdesk-closing-${date}`;
const input=()=>({terminalTotal:100,countedCash:50,file:new File([new Uint8Array([137,80,78,71])],"close.png",{type:"image/png"}),actor:"Front Desk",actorId:"fd-1"});
beforeEach(()=>{
 vi.clearAllMocks();mocks.pulse.mockResolvedValue({date,asOf:`${date}T23:00:00Z`,accounting:{status:"LIVE",message:"Canonical accounting"},financial:{currency:"MXN",cardCollected:100,cashCollected:50}});
 mocks.evidence.mockResolvedValue({id:"proof-1",name:"close.png",path:"proof/close.png",contentType:"image/png"});
 mocks.get.mockImplementation(async(scope:string)=>scope==="house"?{scope,revision:5,state:{tasks:[]}}:null);
 mocks.save.mockResolvedValue({ok:true,documents:[]});
});
describe("closing record and work atomicity",()=>{
 it("saves money comparison, governed task, retained submission and event together",async()=>{
  const result=await submitFrontDeskClosing(input());expect(result.task.status).toBe("SUBMITTED");
  expect(mocks.save).toHaveBeenCalledTimes(1);const [writes,,events]=mocks.save.mock.calls[0];
  expect(writes.map((row:{scope:string})=>row.scope)).toEqual([taskId,"house",`frontdesk-closing-history-${date}`]);
  expect(writes[1].state.tasks[0].submittedById).toBe("fd-1");expect(events[0].payload.controlStatus).toBe("RECONCILED_PENDING_VERIFICATION");
 });
 it("keeps a non-zero discrepancy as work, not a verified financial adjustment",async()=>{const result=await submitFrontDeskClosing({...input(),countedCash:49.99});expect(result.task.status).toBe("IN_PROGRESS");expect(result.record.controlStatus).toBe("VARIANCE_OPEN");});
 it("never overwrites a submitted or independently verified closing",async()=>{
  for(const status of ["SUBMITTED","VERIFIED"]){mocks.get.mockImplementation(async(scope:string)=>scope==="house"?{scope,revision:5,state:{tasks:[{id:taskId,status}]}}:null);await expect(submitFrontDeskClosing(input())).rejects.toThrow(/cannot be overwritten/);}
  expect(mocks.save).not.toHaveBeenCalled();
 });
 it("cannot report completion when the atomic save or event insertion fails",async()=>{mocks.save.mockRejectedValue(new Error("Transaction aborted"));await expect(submitFrontDeskClosing(input())).rejects.toThrow("Transaction aborted");});
});
