"use client";
import ContextualHandover from "@/components/ContextualHandover";
import FrontDeskCommand311 from "@/components/FrontDeskCommand311";
import {FrontDeskExceptionControls} from "@/components/FrontDeskExceptionControls311";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useFrontDeskGuestResolution} from "@/lib/use-front-desk-guest-resolution";

export default function FrontDeskPage(){
 const {state}=useHouseRuntime();
 const resolution=useFrontDeskGuestResolution(state.operatingDate);
 return <>
  <FrontDeskCommand311 savedGuestCases={resolution.savedCases}/>
  <FrontDeskExceptionControls mode="actions" resolution={resolution} summaryAlreadyVisible/>
  <div className="page"><ContextualHandover context="front-desk" compact/></div>
 </>;
}
