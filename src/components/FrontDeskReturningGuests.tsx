"use client";
import {pollVisibleJson} from '@/lib/poll-visible-source';

import {RETURNING_GUEST_BASIS,summarizeReturningGuests} from '@/domain/returning-guests';
import {useEffect,useMemo,useState} from "react";
import type {CloudbedsGuestIntelligence,GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import styles from "./FrontDeskReturningGuests.module.css";
import panels from "./FrontDeskGuestPanels.module.css";
import {guestPanelTime} from "./guest-panel-presentation";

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
  const sourceStatus=!intel?(error?'Unavailable':'Reading history'):summary?.status==='LIVE'?`${summary.count} CONFIRMED`:guests.length?`${guests.length}+ CONFIRMED`:'History incomplete';
  const summaryText=!intel?'Returning-guest status unknown.':guests.length?`${guests.length} confirmed returning guest${guests.length===1?'':'s'} today.`:summary?.count===0?'0 confirmed returning guests today.':unknown?`Unknown history for ${unknown} guest${unknown===1?'':'s'}.`:'Returning-guest total not confirmed.';
  const panel=<div className={panels.pair} data-front-desk-guest-panels><section className={`card ${panels.card}`} aria-label="Returning guests" data-front-desk-returning-guests>
   <div className={panels.head}><div><h3>Returning guests</h3><span className={panels.period}>Today · arrivals and in-house guests</span></div><span className={panels.status}>{sourceStatus}</span></div>
   <p role="status" className={panels.summary}>{!intel&&!error?'Reading Cloudbeds guest history…':summaryText}{guests.length>0&&unknown>0&&<span className={panels.qualification}>{`${unknown} guest${unknown===1?" remains":"s remain"} unknown.`}</span>}</p>
   {guests.length>0&&<div className={panels.people}>{guests.slice(0,8).map(guest=><article className={panels.person} key={`${guest.reservationID}:${guest.guestID||guest.guestName}`}><b>Welcome back · {guest.guestName}</b><p>{currentStay(guest)}</p><small>{guest.stayCount!=null?`${guest.stayCount} recorded stays`:"Stay count unknown"} · last stay {dateLabel(guest.lastStayDate)}</small>{guest.returningHistory?.retained&&<p className={panels.retained}>Last confirmed prior-stay evidence · history not current</p>}{guest.returningHistory?.retained&&<details className={panels.details}><summary>Prior-stay evidence</summary><time dateTime={guest.returningHistory.confirmedAt!}>{guestPanelTime(guest.returningHistory.confirmedAt)}</time></details>}</article>)}</div>}
   <details className={panels.details}><summary>Source and definition</summary><p>{RETURNING_GUEST_BASIS}</p>{summary?.count===0&&<p>No completed prior stay was found in the complete matching guest-ID histories.</p>}{summary?.count==null&&<p>Available history does not confirm a complete zero.</p>}{summary?.status!=="LIVE"&&guests.length>0&&<p>Confirmed matches only; additional returning guests may be unconfirmed.</p>}{error&&<p>{error}</p>}<p>{intel?`${intel.historyEnriched} guest histories enriched · source ${intel.source}`:"Cloudbeds guest history"}</p></details>
   <div className={panels.footer}><span>Completed prior guest-ID stays</span><a href="/operations/guest-intelligence">Open Guest Intelligence →</a></div>
  </section></div>;
  return embedded?panel:<div className={styles.wrap}>{panel}</div>;
}
