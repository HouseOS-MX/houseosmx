"use client";

import {createContext,useContext,useMemo} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {deriveHouseRequirements,summarizeRequirements,type HouseRequirement,type RequirementSummary} from "@/domain/house-automation";

type HouseAutomationContextValue={
  requirements:HouseRequirement[];
  summary:RequirementSummary;
};

const HouseAutomationContext=createContext<HouseAutomationContextValue|null>(null);

export function HouseAutomationProvider({children}:{children:React.ReactNode}){
  const {state}=useHouseRuntime();
  const requirements=useMemo(()=>deriveHouseRequirements(state),[state]);
  const summary=useMemo(()=>summarizeRequirements(requirements),[requirements]);
  return <HouseAutomationContext.Provider value={{requirements,summary}}>{children}</HouseAutomationContext.Provider>;
}

export function useHouseAutomation(){
  const value=useContext(HouseAutomationContext);
  if(!value)throw new Error("useHouseAutomation must be used inside HouseAutomationProvider");
  return value;
}
