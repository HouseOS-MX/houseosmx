import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,expect,it} from "vitest";
import {ArchivedActivityNotice} from "@/components/ArchivedActivityNotice";

const event={type:"ACTIVITY",status:"ARCHIVED",recurrenceSeriesId:"friday"} as const;
const friday={id:"friday",title:"Music night",active:true,endDate:"2027-02-26"};
const saturday={...friday,id:"saturday",title:"Saturday music"};
function render(series=[friday],entry:React.ComponentProps<typeof ArchivedActivityNotice>["event"]=event){
  return renderToStaticMarkup(<ArchivedActivityNotice event={entry} series={series} today="2026-12-18"/>);
}

describe("Archived activity shortcut",()=>{
  it("uses the linked series even when its title has changed",()=>{
    const result=render([saturday,friday]);
    expect(result).toContain("Music night");
    expect(result).not.toContain("Saturday music");
    expect(result).toContain("Go to active series");
    expect(result).toContain('type="button"');
  });
  it("includes the final calendar day",()=>{
    expect(render([{...friday,endDate:"2026-12-18"}])).toContain("Go to active series");
  });
  it.each([
    [[{...friday,active:false},saturday],"paused"],
    [[{...friday,endDate:"2026-12-17"},saturday],"ended"],
    [[{...friday,id:"unrelated"}],"unavailable"],
    [[friday,friday],"unavailable"],
  ] as const)("does not offer an incorrect destination for %j",(rows,reason)=>{
    const html=render([...rows]);
    expect(html).toContain(reason);
    expect(html).not.toContain("<button");
  });
  it("explains a standalone cancellation without a link",()=>{
    const html=render([friday],{...event,recurrenceSeriesId:undefined});
    expect(html).toContain("one-time");
    expect(html).not.toContain("<button");
  });
  it("leaves published activities and other event types alone",()=>{
    expect(render([friday],{...event,status:"PUBLISHED"})).toBe("");
    expect(render([friday],{...event,type:"EVENT"})).toBe("");
  });
});
