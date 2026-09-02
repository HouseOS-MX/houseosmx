import {describe,expect,it} from "vitest";
import {defaultFinancialTargetConfig,percentChange,previousYearDate,targetPace,upliftTarget} from "@/domain/financial-targets";

describe("financial targets",()=>{
 it("compares the same calendar date last year and handles leap day",()=>{expect(previousYearDate("2026-09-02")).toBe("2025-09-02");expect(previousYearDate("2024-02-29")).toBe("2023-02-28")});
 it("applies the initial +10% ADR / RevPAR policy without inventing missing facts",()=>{expect(upliftTarget(500,10)).toBe(550);expect(upliftTarget(null,10)).toBeNull();expect(percentChange(550,500)).toBe(10)});
 it("derives daily and weekly planning pace only when a monthly target exists",()=>{const config={...defaultFinancialTargetConfig,monthlyHouseRevenueTarget:310000,investmentToRecover:3600000,investmentRecoveryMonths:36};const pace=targetPace(config,"2026-09-02");expect(pace.daily).toBeCloseTo(10333.33,2);expect(pace.weekly).toBeCloseTo(72333.33,2);expect(pace.investmentMonthlyContribution).toBe(100000);expect(pace.dailyDerived).toBe(true)});
});
