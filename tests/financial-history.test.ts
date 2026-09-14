import {describe,expect,it} from "vitest";
import {buildDailyFinancialFact} from "../src/domain/financial";

const base={
  property:{id:"8335835769864192",name:"Apapacho Hostal"},
  date:"2026-09-01",
  asOf:"2026-09-01T23:00:00.000Z",
  currency:"MXN",
};

describe("daily financial fact",()=>{
  it("combines room revenue with Parrot revenue without double counting Cloudbeds total revenue",()=>{
    const fact=buildDailyFinancialFact({...base,
      cloudbeds:{status:"LIVE",message:"live",roomRevenue:1000,totalRevenue:1300,itemsAndServicesRevenue:300,adjustments:0,occupancyPct:80,adr:250,revpar:200},
      parrot:{status:"LIVE",basis:"CLOSED_DAY_ARCHIVE",message:"complete archive",revenue:500,grossSales:540,discounts:40,orders:10,itemsSold:22,averageOrder:50},
    });
    expect(fact.completeness).toBe("COMPLETE");
    expect(fact.revenue.roomRevenue).toBe(1000);
    expect(fact.revenue.barRevenue).toBe(500);
    expect(fact.revenue.houseRevenue).toBe(1500);
    expect(fact.revenue.cloudbedsReportedTotalRevenue).toBe(1300);
    expect(fact.revenue.roomSharePct).toBe(66.67);
    expect(fact.revenue.barSharePct).toBe(33.33);
  });

  it("refuses to present a partial source as total House revenue",()=>{
    const fact=buildDailyFinancialFact({...base,
      cloudbeds:{status:"LIVE",message:"live",roomRevenue:1000,totalRevenue:1000,itemsAndServicesRevenue:0,adjustments:0,occupancyPct:80,adr:250,revpar:200},
      parrot:null,
      parrotError:"Parrot unavailable",
    });
    expect(fact.completeness).toBe("PARTIAL");
    expect(fact.revenue.roomRevenue).toBe(1000);
    expect(fact.revenue.barRevenue).toBeNull();
    expect(fact.revenue.houseRevenue).toBeNull();
    expect(fact.sources.parrot.status).toBe("UNAVAILABLE");
  });

  it("keeps COGS and gross margin unavailable until inventory history is trustworthy",()=>{
    const fact=buildDailyFinancialFact({...base,
      cloudbeds:null,
      cloudbedsError:"Cloudbeds unavailable",
      parrot:{status:"LIVE",basis:"CLOSED_DAY_ARCHIVE",message:"complete archive",revenue:500,grossSales:540,discounts:40,orders:10,itemsSold:22,averageOrder:50},
    });
    expect(fact.costs.status).toBe("DEFERRED");
    expect(fact.costs.cogs).toBeNull();
    expect(fact.costs.grossMargin).toBeNull();
  });
});
