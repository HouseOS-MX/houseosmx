import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,expect,it,vi} from "vitest";
import MarketingTool from "@/app/tools/marketing/page";

const runtime=vi.hoisted(()=>({
  state:{
    calendarEvents:["A","B","C"].map((id,index)=>({id,title:"Trivia",status:"PUBLISHED",type:"EVENT",date:"2099-12-0"+(index+1)})),
    marketingItems:[
      {id:"1",eventId:"A",stage:"BRIEF",title:"First plan"},
      {id:"2",eventId:"B",stage:"CREATIVE",title:"Second plan"},
      {id:"3",stage:"RESULTS",title:"Standalone item"}
    ]
  },
  generateMarketingForEvent:vi.fn(),setMarketingStage:vi.fn(),setMarketingPromiseStatus:vi.fn()
}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>runtime}));
vi.mock("@/components/ToolsNav",()=>({ToolsNav:()=>null}));
vi.mock("@/components/Primitives",()=>({PageHeader:()=>null}));
let renderer:ReactTestRenderer;
afterEach(async()=>{await act(async()=>renderer?.unmount());vi.unstubAllGlobals();});
it("keeps plans for repeated names separate and preserves standalone items and stage actions",async()=>{
  vi.stubGlobal("document",{getElementById:()=>null});
  await act(async()=>{renderer=create(<MarketingTool/>);});
  const button=(name:string)=>renderer.root.findAllByType("button").filter(b=>b.children.join("")===name);
  const items=()=>renderer.root.findAllByType("select").map(item=>item.props["aria-label"]);
  expect(items()).toHaveLength(3);
  await act(async()=>button("View plan")[1].props.onClick());
  expect(items()).toEqual(["Stage for Second plan"]);
  expect(runtime.setMarketingStage).not.toHaveBeenCalled();
  await act(async()=>renderer.root.findByType("select").props.onChange({target:{value:"APPROVED"}}));
  expect(runtime.setMarketingStage).toHaveBeenCalledWith("2","APPROVED");
  await act(async()=>button("Show all")[0].props.onClick());
  expect(items()).toContain("Stage for Standalone item");
  await act(async()=>button("Generate plan")[0].props.onClick());
  expect(runtime.generateMarketingForEvent).toHaveBeenCalledWith("C");
});
