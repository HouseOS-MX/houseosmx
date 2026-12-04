"use client";
import ContextualHandover from "@/components/ContextualHandover";
import FrontDeskCommand311 from "@/components/FrontDeskCommand311";

export default function FrontDeskPage(){
 return <>
  <FrontDeskCommand311/>
  <div className="page"><ContextualHandover context="front-desk" compact/></div>
 </>;
}
