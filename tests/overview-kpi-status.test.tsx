import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,expect,it} from "vitest";
import {OverviewKpiStatus} from "@/components/OverviewKpiStatus";
import {assessKpi,type KpiScope,type KpiTarget} from "@/domain/overview-kpi-performance";

const scope:KpiScope={propertyId:"fixture",metric:"fixture",department:"fixture",segment:"fixture",unit:"MXN",date:"2026-10-22"};
const {date:_,...identity}=scope;
const target:KpiTarget={scope:identity,value:100,direction:"HIGHER",warningBoundary:90,source:"Synthetic approved policy",effectiveFrom:"2026-10-01",freshness:"CURRENT",phase:"CLOSED"};
const evidence={source:"Synthetic completed facts",date:scope.date,asOf:"2026-10-23T07:00:00Z",freshness:"COMPLETE",complete:true,phase:"CLOSED" as const};
describe("accessible KPI status",()=>{
 it.each([[105,"GREEN","ON TARGET"],[95,"YELLOW","AT RISK"],[80,"RED","BELOW TARGET"],[null,"NEUTRAL","NOT ASSESSED"]])("provides a readable status for %s",(actual,status,label)=>{
  const result=assessKpi({scope,actual,evidence,target}),html=renderToStaticMarkup(<OverviewKpiStatus assessment={result}/>);
  expect(html).toContain(`data-kpi-status="${status}"`);expect(html).toContain(label);expect(html).toContain(scope.date);
  if(status!=="NEUTRAL"){expect(html).toContain("effective 2026-10-01");expect(html).toContain("Synthetic approved policy")}
 });
 it("does not invent variance when evidence is missing",()=>{const html=renderToStaticMarkup(<OverviewKpiStatus assessment={assessKpi({scope,actual:null,evidence,target})}/>);expect(html).not.toContain("+0.0%");expect(html).toContain("Actual value unavailable")});
 it("does not describe an unfavorable lower-is-better result as below target",()=>{const html=renderToStaticMarkup(<OverviewKpiStatus assessment={assessKpi({scope,actual:150,evidence,target:{...target,direction:"LOWER",warningBoundary:110}})}/>);expect(html).toContain("ABOVE LIMIT");expect(html).not.toContain("BELOW TARGET")});
});
