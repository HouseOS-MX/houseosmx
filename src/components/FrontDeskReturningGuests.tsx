"use client";
import {pollVisibleJson} from '@/lib/poll-visible-source';

import {RETURNING_GUEST_BASIS,summarizeReturningGuests} from '@/domain/returning-guests';
import {useEffect,useMemo,useState} from "react";
import type {CloudbedsGuestIntelligence,GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import styles from "./FrontDeskReturningGuests.module.css";

const dateLabel=(value:string|null)=>{if(!value)return"Previous stay date unavailable";const parsed=new Date(`${value.slice(0,10)}T12:00:00Z`);if(Number.isNaN(parsed.getTime()))return value;return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(parsed);};
const currentStay=(guest:GuestSignal)=>guest.checkIn&&guest.checkOut?`${guest.checkIn.slice(0,10)} → ${guest.checkOut.slice(0,10)}`:guest.checkIn?`Arrived ${guest.checkIn.slice(0,10)}`:"Current stay";

export default function FrontDeskReturningGuests({embedded=false}:{embedded?:boolean}={}){
  const [intel,setIntel]=useState<CloudbedsGuestIntelligence|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>pollVisibleJson<CloudbedsGuestIntelligence>(
    '/api/integrations/cloudbeds/guest-intelligence',60_000,'Returning-guest intelligence unavailable',
    setIntel,message=>{
      if(message)setIntel(null);
      setError(message);
    }
  ),[]);
  const summary=useMemo(()=>intel?summarizeReturningGuests(intel):null,[intel]);
  const guests=summary?.guests??[],unknown=summary?.unknown??0;
  const panel=<section className={`card ${styles.card}`} aria-label="Returning guests"><div className={styles.head}><div><div className={styles.eyebrow}>Guest intelligence · Front Desk</div><h3>Returning guests</h3><p>Recognize guests who have stayed with us before, using completed prior stays linked to today&apos;s arrivals and in-house guests.</p></div><span className={styles.status}>{intel?`${summary?.count==null?"UNKNOWN":`${summary.count}${summary.status!=="LIVE"?"+":""} CONFIRMED`} · ${summary?.status}`:error?"UNAVAILABLE":"CONNECTING"}</span></div><div className={styles.list}>{guests.slice(0,8).map(guest=><div className={styles.row} key={`${guest.reservationID}:${guest.guestID||guest.guestName}`}><div><b>Welcome back · {guest.guestName}</b><p>{currentStay(guest)}</p><small>{guest.stayCount!=null?`${guest.stayCount} recorded stays`:"Stay count unknown"} · last stay {dateLabel(guest.lastStayDate)}</small>{guest.returningHistory?.retained&&<p>Last confirmed prior-stay evidence · <time dateTime={guest.returningHistory.confirmedAt!}>{guest.returningHistory.confirmedAt}</time> · history not current</p>}</div><span>RETURNING</span></div>)}{intel&&!guests.length&&<div className={styles.empty}>{summary?.count===0?"No completed prior stay was found in the complete matching guest-ID histories.":"Returning-guest total unknown. Available history does not confirm a complete zero."}{unknown?` ${unknown} guest${unknown===1?" remains":"s remain"} unknown.`:""}</div>}{!intel&&<div className={styles.empty}>{error||"Reading Cloudbeds guest history…"}</div>}</div><p>{guests.length>0&&unknown>0?`${unknown} guest${unknown===1?" remains":"s remain"} unknown. `:""}{RETURNING_GUEST_BASIS}{summary?.status!=="LIVE"&&guests.length>0?" Confirmed matches only; additional returning guests may be unconfirmed.":""}</p><div className={styles.footer}><span>{intel?`${intel.historyEnriched} guest histories enriched · source ${intel.source}`:"Cloudbeds guest history"}</span><a href="/operations/guest-intelligence">Open Guest Intelligence →</a></div></section>;
  return embedded?panel:<div className={styles.wrap}>{panel}</div>;
}
