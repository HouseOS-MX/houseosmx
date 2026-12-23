"use client";

import {createPortal} from "react-dom";
import {useEffect,useMemo,useState} from "react";
import {usePathname} from "next/navigation";
import type {ToolsState} from "@/domain/tools";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {loadRetainedOverviewGuests,loadOverviewGuestIntelligence,OVERVIEW_DOB_REFRESH_MS} from "@/lib/overview-guest-intelligence-client";
import {assessBirthdaySource} from '@/domain/birthday-source';
import type {BirthdaySnapshot} from '@/domain/front-desk-birthdays';

type BirthdayGuest={
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 birthdayDate:string|null;
 birthdayInDays:number|null;
};
type BirthdayCompanion={guestID:string|null;guestName:string;contactAvailable:boolean};
type BirthdayPlanning={
 reservationID:string;
 partySize:number|null;
 travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";
 companionCount:number|null;
 companions:BirthdayCompanion[];
 formalGroupBooking:boolean;
 source:"CLOUDBEDS_RESERVATION";
};
export type LookAheadGuestIntel={
 retained?:boolean;
 ok:true;
 date:string;
 dobSync?:BirthdaySnapshot['dobSync'];
 guestDataCoverage?:BirthdaySnapshot['guestDataCoverage'];
 upcomingBirthdays?:BirthdayGuest[];
 birthdayPlanning?:Record<string,BirthdayPlanning>;
};

const addDays=(value:string,days:number)=>{const date=new Date(`${value}T00:00:00Z`);date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);};
const mexicoCityDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const dateOnly=(value:string|null)=>value?.slice(0,10)||null;
const birthdayKey=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const birthdayTiming=(guest:BirthdayGuest)=>dateOnly(guest.birthdayDate)===dateOnly(guest.checkIn)?"ARRIVAL DAY":dateOnly(guest.birthdayDate)===dateOnly(guest.checkOut)?"DEPARTURE DAY":"DURING STAY";

function findEventCard(){
 const candidates=Array.from(document.querySelectorAll<HTMLElement>("div"));
 const label=candidates.find(node=>node.hasAttribute("data-program-heading")||(node.children.length===0&&node.textContent?.trim().startsWith("TODAY · HOUSE CALENDAR · ACTIVITY + EVENT")));
 const card=label?.closest<HTMLElement>("section.card")||null;
 return card?.closest('[data-overview-authority="CANONICAL_SERVER"]')?null:card;
}

function birthdayPartyCopy(guest:BirthdayGuest,planning?:BirthdayPlanning){
 const timing=birthdayTiming(guest);
 if(!planning)return `${timing} · party details unavailable`;
 const contacts=planning.companions.filter(item=>item.contactAvailable).length;
 if(planning.travelParty==="SOLO")return `${timing} · Solo · house-led surprise`;
 if(planning.travelParty==="PAIR")return `${timing} · Pair · 1 companion${contacts?" · contact available":""}`;
 if(planning.travelParty==="GROUP")return `${timing} · Group · ${planning.companionCount??"?"} companions${contacts?` · ${contacts} contact${contacts===1?"":"s"} available`:""}`;
 return `${timing} · party details unavailable`;
}

export function TomorrowLookAheadBridge(){
 const pathname=usePathname();
 const {user,profile,verification}=useAccessSession();
 const guestAllowed=verification==='AUTHENTICATED'&&Boolean(profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW'));
 const guestScope=JSON.stringify([clientSecurityIdentity(user,profile),guestAllowed,pathname]);
 const {state}=useToolsRuntime();
 const [host,setHost]=useState<HTMLElement|null>(null);
 const [guestIntel,setLookAheadGuestIntel]=useState<LookAheadGuestIntel|null>(null);
 const [guestFailed,setGuestFailed]=useState(false);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setHost(null);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setHost(findEventCard()));};
  locate();
  const observer=new MutationObserver(locate);
  observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  setLookAheadGuestIntel(null);setGuestFailed(false);
  if(pathname!=="/operations/overview"||!guestAllowed)return;
  let active=true;
  let freshAccepted=false;
  void loadRetainedOverviewGuests<LookAheadGuestIntel>().then(body=>{if(active&&!freshAccepted)setLookAheadGuestIntel(body)}).catch(()=>{});
  const load=()=>loadOverviewGuestIntelligence<LookAheadGuestIntel>().then(body=>{if(active){freshAccepted=true;setLookAheadGuestIntel(body);setGuestFailed(false);}}).catch(()=>{if(active)setGuestFailed(true)});
  void load();const timer=window.setInterval(()=>void load(),OVERVIEW_DOB_REFRESH_MS);return()=>{active=false;window.clearInterval(timer);};
 },[guestScope]);

 const baseDate=guestIntel?.date||mexicoCityDate();
 if(pathname!=="/operations/overview"||!host)return null;
 return createPortal(<TomorrowLookAhead tools={state} baseDate={baseDate} guestIntel={guestAllowed?guestIntel:null} guestFailed={guestFailed}/>,host);
}

/** Same look-ahead presentation, supplied by the existing screen-owned sources. */
export function TomorrowLookAhead({tools,baseDate,guestIntel,guestFailed,projection,birthdayBaseDate,birthdayIncomplete=false,birthdayExpired=false,lastConfirmedBirthdays=null,birthdayEntriesShownElsewhere=false}:{tools?:ToolsState;baseDate:string;guestIntel:LookAheadGuestIntel|null;guestFailed:boolean;birthdayBaseDate?:string;birthdayIncomplete?:boolean;birthdayExpired?:boolean;birthdayEntriesShownElsewhere?:boolean;lastConfirmedBirthdays?:number|null;projection?:{date:string;birthdayDate?:string;birthdayNames?:string[];items:Array<{id:string;type:'ACTIVITY'|'EVENT';title:string;start:string;end:string;location:string;owner:string}>;birthdays:number|null;lastConfirmedBirthdays?:number|null;birthdayEvidence?:{detail:string}}}){
 const [now,setNow]=useState(Date.now),confirmedAt=guestIntel?.dobSync?.lastConfirmedAt;
 useEffect(()=>{setNow(Date.now());const stamp=Date.parse(confirmedAt??''),delay=stamp+600001-Date.now();if(!Number.isFinite(delay)||delay<=0)return;const timer=setTimeout(()=>setNow(Date.now()),delay);return()=>clearTimeout(timer)},[confirmedAt,birthdayBaseDate]);
 const birthdayEvidence=guestIntel?.dobSync?assessBirthdaySource({...guestIntel,birthdays:guestIntel.upcomingBirthdays?.filter(g=>g.birthdayInDays===0)},birthdayBaseDate??mexicoCityDate(),now,guestFailed):null;
 const tomorrowDate=projection?.date||addDays(baseDate,1);
 const tomorrowItems=useMemo(()=>projection?.items??(tools?.calendarEvents||[]).filter(item=>item.date===tomorrowDate&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start)),[tools?.calendarEvents,tomorrowDate,projection?.items]);
 const birthdayTomorrowDate=projection?.birthdayDate||addDays(birthdayBaseDate??baseDate,1),splitDates=birthdayTomorrowDate!==tomorrowDate;
 const birthdaySnapshot=birthdayBaseDate&&guestIntel?.date!==birthdayBaseDate||birthdayEvidence&&birthdayEvidence.counts.upcoming===null?null:guestIntel;
 const tomorrowBirthdays=(birthdaySnapshot?.upcomingBirthdays??[]).filter(guest=>dateOnly(guest.birthdayDate)===birthdayTomorrowDate);
 const projectedNames=projection?.birthdayNames??[];

 const retainedCount=projection?.lastConfirmedBirthdays??lastConfirmedBirthdays??birthdayEvidence?.lastConfirmed?.tomorrow;
 const birthdayCount=projection?projection.birthdays??retainedCount:tomorrowBirthdays.length||retainedCount;
 const expired=projection?projection.birthdays===null&&(retainedCount??0)>0:birthdayExpired||birthdayEvidence?.phase==='EXPIRED';
 const hasAnything=tomorrowItems.length>0||!birthdayEntriesShownElsewhere&&(tomorrowBirthdays.length>0||(birthdayCount??0)>0);

 return (<section data-houseos-tomorrow-lookahead="true" style={{marginTop:16,paddingTop:12,borderTop:"1px solid rgba(23,23,21,.28)"}}>
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10,marginBottom:8,flexWrap:splitDates?"wrap":undefined}}>
   <strong style={{font:"8px var(--mono)",letterSpacing:".08em",textTransform:"uppercase"}}>Tomorrow · look ahead</strong>
   <span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.72}}>{projection?<>{tomorrowDate.slice(5)}{splitDates?` · birthdays ${birthdayTomorrowDate.slice(5)}`:''}</>:splitDates?`Programming · ${tomorrowDate} / Birthdays · ${birthdayTomorrowDate}`:tomorrowDate.slice(5)}</span>
  </div>
  {hasAnything?<div style={{display:"grid",gap:6}}>
   {tomorrowItems.slice(0,3).map(item=><div key={item.id} style={{display:"grid",gridTemplateColumns:"72px minmax(0,1fr)",gap:8,borderTop:"1px solid rgba(23,23,21,.18)",paddingTop:6}}>
    <span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.68}}>{item.type}</span>
    <div><b style={{display:"block",fontSize:10,lineHeight:1.25}}>{item.title}</b><small style={{display:"block",font:"7px/1.4 var(--mono)",opacity:.76}}>{item.start||"TBD"}{item.end&&item.end!=="TBD"?`–${item.end}`:""} · {item.location} · {item.owner}</small></div>
   </div>)}
   {!birthdayEntriesShownElsewhere&&!tomorrowBirthdays.length&&!projectedNames.length&&(birthdayCount??0)>0&&<div style={{display:"grid",gridTemplateColumns:"72px minmax(0,1fr)",gap:8,borderTop:"1px solid rgba(23,23,21,.18)",paddingTop:6}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.68}}>Birthday</span><b style={{fontSize:10,lineHeight:1.25}}>🎂 {String(birthdayCount)+' '+(expired?'last-confirmed':'confirmed')+' birthday stay'+(birthdayCount===1?'':'s')}</b></div>}
   {!birthdayEntriesShownElsewhere&&!!projectedNames.length&&<div style={{borderTop:'1px solid rgba(23,23,21,.18)',paddingTop:6,fontSize:12,lineHeight:1.45}}><span>Birthday · {birthdayTomorrowDate}</span><b style={{display:'block'}}>{expired?'Last confirmed · ':''}{projectedNames.join(' · ')}</b></div>}
   {!birthdayEntriesShownElsewhere&&tomorrowBirthdays.slice(0,3).map(guest=>{const planning=guestIntel?.birthdayPlanning?.[birthdayKey(guest)];return <div key={birthdayKey(guest)} style={{display:"grid",gridTemplateColumns:"72px minmax(0,1fr)",gap:8,borderTop:"1px solid rgba(23,23,21,.18)",paddingTop:6}}>
    <span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.68}}>Birthday{splitDates?` · ${birthdayTomorrowDate.slice(5)}`:""}</span>
    <div><b style={{display:"block",fontSize:10,lineHeight:1.25}}>🎂 {guest.guestName}</b><small style={{display:"block",font:"7px/1.4 var(--mono)",opacity:.76}}>{birthdayPartyCopy(guest,planning)}</small></div>
   </div>})}
   {tomorrowItems.length+(birthdayEntriesShownElsewhere?0:tomorrowBirthdays.length)>6&&<small style={{font:"7px var(--mono)",opacity:.72}}>+{tomorrowItems.length+(birthdayEntriesShownElsewhere?0:tomorrowBirthdays.length)-6} more tomorrow</small>}
  </div>:<p style={{margin:0,fontSize:8,lineHeight:1.45,opacity:.72}}>{birthdayEntriesShownElsewhere?"No published activity/event tomorrow.":birthdayIncomplete?"No published activity/event tomorrow · birthday evidence incomplete; additional birthdays may be unconfirmed.":projection?projection.birthdays==null?"No published activity/event tomorrow · birthday count unavailable":"No published activity/event or confirmed birthday stay tomorrow.":!Array.isArray(birthdaySnapshot?.upcomingBirthdays)?`No published activity/event tomorrow · birthday feed ${guestFailed?"unavailable":"refreshing"}`:splitDates?`No published programming on ${tomorrowDate} · ${birthdaySnapshot?.retained||guestFailed?"last-confirmed ":""}birthday snapshot has no stay on calendar ${birthdayTomorrowDate}.`:birthdaySnapshot?.retained||guestFailed?"No published activity/event tomorrow · last-confirmed birthday snapshot has no stay tomorrow":"No published activity/event or birthday stay tomorrow."}</p>}
  {!birthdayEntriesShownElsewhere&&hasAnything&&birthdayIncomplete&&<p style={{margin:"6px 0 0",fontSize:8,lineHeight:1.45,opacity:.72}}>Confirmed birthdays only · additional birthdays may be unconfirmed.</p>}
  {!birthdayEntriesShownElsewhere&&expired&&<p role="status" style={{margin:'6px 0 0',fontSize:8,lineHeight:1.45}}>Birthday confirmation expired · last confirmed information only. Current birthday count is unknown.</p>}
 </section>);
}
