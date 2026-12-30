"use client";
import {Suspense} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {useAccessSession} from "@/components/AccessGate";
import PersonalHandover from "@/components/PersonalHandover";
import GuestOperationalTask from "@/components/GuestOperationalTask";
import ContextualHandover from "@/components/ContextualHandover";
import FrontDeskCommand311 from "@/components/FrontDeskCommand311";

export default function FrontDeskPage(){
 const {profile}=useAccessSession();
 if(profile?.frontDeskOnly&&profile.deskPersonalHandover)return <Suspense fallback={null}><DeskWithPersonalWork/></Suspense>;
 return <Desk/>;
}

function DeskWithPersonalWork(){
 const query=useSearchParams(),task=query.get("handoff");
 if(!task&&query.get("handover")!=="personal")return <Desk/>;
 return <>
  <div className="page"><Link className="btn" href="/app">Back to Front Desk</Link></div>
  {task?<GuestOperationalTask id={task}/>:<PersonalHandover/>}
 </>;
}

function Desk(){
 return <>
  <FrontDeskCommand311/>
  <div className="page"><ContextualHandover context="front-desk" compact/></div>
 </>;
}
