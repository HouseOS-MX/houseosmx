"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {useAccessSession} from "@/components/AccessGate";


// Keep old bookmarks and the root landing route within the existing access rules.
export default function OperationsPage(){
 const {profile,verification}=useAccessSession();
 const router=useRouter();
 const target="/operations/automation";
 useEffect(()=>{
  if(verification==="AUTHENTICATED"&&profile)router.replace(target+window.location.search+window.location.hash);
 },[router,target,profile,verification]);
 return <p className="page"><Link href={target}>Continue to Deeper House →</Link></p>;
}
