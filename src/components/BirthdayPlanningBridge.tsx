"use client";

import {createPortal} from "react-dom";
import {useEffect,useState} from "react";

type BirthdayGuest={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;birthdayDate:string|null;birthdayInDays:number|null};
type Companion={guestID:string|null;guestName:string;contactAvailable:boolean};
type Planning={reservationID:string;partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";companionCount:number|null;companions:Companion[];formalGroupBooking:boolean;source:"CLOUDBEDS_RESERVATION"};
type Payload={ok:true;upcomingBirthdays:BirthdayGuest[];birthdayHorizonDays:number;birthdayPlanning?:Record<string,Planning>};

const dateOnly=(value:string|null)=>value?.slice(0,10)||null;
const keyFor=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const timingFor=(guest:BirthdayGuest)=>dateOnly(guest.birthdayDate)===dateOnly(guest.checkIn)?"ARRIVAL DAY":dateOnly(guest.birthdayDate)===dateOnly(guest.checkOut)?"DEPARTURE DAY":"DURING STAY";
const timingAction=(timing:string)=>timing==="ARRIVAL DAY"?"Coordinate before check-in":timing==="DEPARTURE DAY"?"Celebrate before checkout":"Coordinate discreetly during the stay";

function findBirthdayCard(){
 const headings=Array.from(document.querySelectorAll<HTMLElement>("h3"));
 const heading=headings.find(node=>node.textContent?.trim().toLowerCase()==="upcoming birthdays");
 return heading?.closest<HTMLElement>(".card")||null;
}

export function BirthdayPlanningBridge(){
 const [host,setHost]=useState<HTMLElement|null>(null);
 const [data,setData]=useState<Payload|null>(null);
 const [failed,setFailed]=useState(false);

 useEffect(()=>{
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   const card=findBirthdayCard();if(!card){setHost(null);return;}
   let node=document.querySelector<HTMLElement>("[data-birthday-planning-host]");
   if(!node){node=document.createElement("section");node.dataset.birthdayPlanningHost="true";node.className="card fd-guest-care311";card.insertAdjacentElement("afterend",node);}
   setHost(node);
  });};
  locate();const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();const node=document.querySelector<HTMLElement>("[data-birthday-planning-host]");node?.remove();};
 },[]);

 useEffect(()=>{
  let active=true;
  const load=()=>fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async response=>{const body=await response.json() as Payload|{ok:false};if(!response.ok||!body.ok)throw new Error("birthday-planning");return body as Payload;}).then(body=>{if(active){setData(body);setFailed(false);}}).catch(()=>{if(active){setData(null);setFailed(true);}});
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer);};
 },[]);

 if(!host)return null;
 const birthdays=data?.upcomingBirthdays??[];
 return createPortal(<>
  <div className="cardhead"><h3>Celebration planning</h3><span>{data?`${birthdays.length} BIRTHDAY STAY${birthdays.length===1?"":"S"}`:failed?"CLOUDBEDS UNAVAILABLE":"CONNECTING"}</span></div>
  <p className="policy">Only birthdays that occur on arrival day, during the stay, or on departure day appear here. Party labels describe reservation size only; House OS does not infer whether companions are partners, friends or family.</p>
  <div className="fd-guest-list311">
   {birthdays.slice(0,7).map(guest=>{
    const timing=timingFor(guest),planning=data?.birthdayPlanning?.[keyFor(guest)];
    const companionNames=planning?.companions.map(item=>item.guestName).filter(name=>name&&name!=="Guest")??[];
    const contacts=planning?.companions.filter(item=>item.contactAvailable).length??0;
    const party=planning?.travelParty??"UNKNOWN";
    const partyText=party==="SOLO"?"Solo · house-led surprise":party==="PAIR"||party==="GROUP"?`${party==="PAIR"?"Pair":"Group"} · ${planning?.companionCount??0} companion${planning?.companionCount===1?"":"s"} on reservation`:"Party details unavailable";
    const coordination=party==="SOLO"?"No companion on reservation":companionNames.length?`Coordinate with ${companionNames.slice(0,3).join(" · ")}${companionNames.length>3?` · +${companionNames.length-3} more`:""}${contacts?` · ${contacts} contact${contacts===1?"":"s"} available`:""}`:planning&&(planning.companionCount??0)>0?`${planning.companionCount} companion${planning.companionCount===1?"":"s"} recorded · verify contact in Cloudbeds`:"Verify reservation party before planning";
    return <div className={`fd-guest-row311 ${guest.birthdayInDays===0?"severity-high":""}`} key={keyFor(guest)}><div><b>🎂 {guest.guestName}</b><p>{timing} · {partyText}</p><small>{timingAction(timing)} · {coordination}{planning?.formalGroupBooking?" · formal group booking":""}</small></div><span>{guest.birthdayInDays===0?"TODAY":guest.birthdayInDays===1?"TOMORROW":`IN ${guest.birthdayInDays} DAYS`}</span></div>;
   })}
   {data&&!birthdays.length&&<p className="fd-empty311">No birthday occurs during a scheduled stay in the next {data.birthdayHorizonDays} days.</p>}
   {!data&&<p className="fd-empty311">{failed?"Celebration planning data is unavailable.":"Reading birthday stays and reservation parties…"}</p>}
  </div>
 </>,host);
}
