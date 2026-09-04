"use client";

import {createPortal} from "react-dom";
import {useEffect,useMemo,useState} from "react";
import styles from "./GuestMomentsBridge.module.css";

type BirthdayGuest={
  reservationID:string;
  guestID:string|null;
  guestName:string;
  checkIn:string|null;
  checkOut:string|null;
  birthdayDate:string|null;
  birthdayInDays:number|null;
};

type BirthdayPlanning={
  reservationID:string;
  partySize:number|null;
  travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";
  companionCount:number|null;
  formalGroupBooking:boolean;
  source:"CLOUDBEDS_RESERVATION";
};

type GuestIntelligence={
  ok:true;
  date:string;
  upcomingBirthdays?:BirthdayGuest[];
  birthdayPlanning?:Record<string,BirthdayPlanning>;
};

type View="FRONT_DESK"|"BAR";
type Host={node:HTMLElement;view:View};

const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const keyFor=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const normalize=(value:string|null|undefined)=>value?.trim().toLowerCase()||"";

function cardForHeading(labels:string[]){
  const headings=Array.from(document.querySelectorAll<HTMLElement>("h2,h3"));
  for(const label of labels){
    const heading=headings.find(node=>normalize(node.textContent)===label);
    const card=heading?.closest<HTMLElement>(".card");
    if(card)return card;
  }
  return null;
}

function target(){
  const frontDesk=cardForHeading(["guests in house","returning guests","upcoming birthdays"]);
  if(frontDesk)return{anchor:frontDesk,view:"FRONT_DESK" as const};
  const bar=cardForHeading(["bar readiness"]);
  if(bar)return{anchor:bar,view:"BAR" as const};
  return null;
}

function partyLabel(planning:BirthdayPlanning|undefined){
  if(!planning||planning.travelParty==="UNKNOWN")return"Cloudbeds reservation party: unknown · human verification pending";
  if(planning.travelParty==="SOLO")return"Cloudbeds: SOLO reservation · human verification pending";
  const size=planning.partySize??(planning.companionCount===null?null:planning.companionCount+1);
  return `Cloudbeds: ${planning.travelParty} reservation${size?` · ${size} guests`:""} · human verification pending`;
}

export function GuestMomentsBridge(){
  const [data,setData]=useState<GuestIntelligence|null>(null);
  const [host,setHost]=useState<Host|null>(null);

  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"})
      .then(async response=>{const body=await response.json() as GuestIntelligence|{ok:false};if(!response.ok||!body.ok)throw new Error("guest-moments");return body as GuestIntelligence;})
      .then(body=>{if(active)setData(body);})
      .catch(()=>{if(active)setData(null);});
    void load();
    const timer=window.setInterval(()=>void load(),60000);
    return()=>{active=false;window.clearInterval(timer);};
  },[]);

  const moments=useMemo(()=>{
    if(!data)return[];
    return(data.upcomingBirthdays??[])
      .filter(guest=>guest.birthdayInDays===1&&dateOnly(guest.checkIn)===data.date)
      .sort((a,b)=>a.guestName.localeCompare(b.guestName));
  },[data]);

  useEffect(()=>{
    let frame=0;
    const remove=()=>{
      document.querySelector<HTMLElement>("[data-guest-moments-host]")?.remove();
      setHost(null);
    };
    if(!moments.length){remove();return;}
    const locate=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const destination=target();
        if(!destination){remove();return;}
        let node=document.querySelector<HTMLElement>("[data-guest-moments-host]");
        const currentView=node?.dataset.guestMomentsView as View|undefined;
        const correctPosition=node?.nextElementSibling===destination.anchor;
        if(node&&(!correctPosition||currentView!==destination.view)){node.remove();node=null;}
        if(!node){
          node=document.createElement("section");
          node.dataset.guestMomentsHost="true";
          node.dataset.guestMomentsView=destination.view;
          node.className=`card ${styles.host}`;
          destination.anchor.insertAdjacentElement("beforebegin",node);
        }
        setHost({node,view:destination.view});
      });
    };
    locate();
    const observer=new MutationObserver(locate);
    observer.observe(document.body,{childList:true,subtree:true});
    return()=>{cancelAnimationFrame(frame);observer.disconnect();document.querySelector<HTMLElement>("[data-guest-moments-host]")?.remove();setHost(null);};
  },[moments.length]);

  if(!host||!moments.length)return null;

  return createPortal(<>
    <div className={styles.head}>
      <div>
        <div className={styles.eyebrow}>Guest awareness · today</div>
        <h3>Guest Moments</h3>
      </div>
      <span className={styles.count}>{moments.length} TO NOTICE TODAY</span>
    </div>
    <div className={styles.list}>
      {moments.map(guest=>{
        const planning=data?.birthdayPlanning?.[keyFor(guest)];
        const groupContext=planning?.travelParty==="PAIR"||planning?.travelParty==="GROUP";
        return <article className={styles.moment} key={keyFor(guest)}>
          <div className={styles.momentHead}>
            <div><b>{guest.guestName}</b><span>Birthday tomorrow · arriving today</span></div>
            <span className={styles.badge}>BIRTHDAY</span>
          </div>
          <p className={styles.source}>{partyLabel(planning)}</p>
          {host.view==="FRONT_DESK"?<>
            <p className={styles.guidance}>Welcome normally. Pay attention to the real context: are they actually alone, meeting friends here, already connected with guests, quiet or private, open, or immediately social?</p>
            {groupContext&&<p className={styles.guidance}>If appropriate, discreetly speak with one person who knows them. Understand what the guest would actually enjoy before involving the group.</p>}
            {!groupContext&&<p className={styles.guidance}>If the guest arrives with or later joins people despite the reservation context, one discreet conversation with someone who knows them can add useful context.</p>}
            <p className={styles.rule}>Do not promise anything. If a personalized poster may fit, get a photo only with the guest&apos;s knowledge and permission.</p>
          </>:<>
            <p className={styles.guidance}>Birthday preparation is in progress. If you naturally interact, notice what they enjoy, who they are spending time with, whether they seem comfortable with attention, and anything useful they mention.</p>
            <p className={styles.rule}>Do not interview the guest. Do not promise anything. Useful observations belong to the same shared Guest Moment.</p>
          </>}
        </article>;
      })}
    </div>
    <div className={styles.footer}>
      <span>Observe today → recommend tonight → prepare for tomorrow</span>
      <a href="/operations/briefing">Open Daily Brief →</a>
    </div>
  </>,host.node);
}
