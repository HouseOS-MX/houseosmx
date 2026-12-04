"use client";
import guestPanels from './FrontDeskGuestPanels.module.css';

type BirthdayGuest={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;birthdayDate:string|null;birthdayInDays:number|null};
type Companion={guestID:string|null;guestName:string;contactAvailable:boolean};
type Planning={reservationID:string;partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";companionCount:number|null;companions:Companion[];formalGroupBooking:boolean;source:"CLOUDBEDS_RESERVATION"};
type Payload={ok:true;upcomingBirthdays:BirthdayGuest[];birthdayHorizonDays:number;birthdayPlanning?:Record<string,Planning>};

const dateOnly=(value:string|null)=>value?.slice(0,10)||null;
const keyFor=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const timingFor=(guest:BirthdayGuest)=>dateOnly(guest.birthdayDate)===dateOnly(guest.checkIn)?"ARRIVAL DAY":dateOnly(guest.birthdayDate)===dateOnly(guest.checkOut)?"DEPARTURE DAY":"DURING STAY";
const timingAction=(timing:string)=>timing==="ARRIVAL DAY"?"Coordinate before check-in":timing==="DEPARTURE DAY"?"Celebrate before checkout":"Coordinate discreetly during the stay";


/** Uses the Front Desk verified source lifetime; never starts an independent read. */
export function BirthdayPlanningPanel({data,phase,message,calendarDate,compactEvidence=false}:{data:Payload|null;phase:string;message:string;calendarDate?:string;compactEvidence?:boolean}){
 const failed=phase!=="LOADING";
 const birthdays=data?.upcomingBirthdays??[];
 return <section className={`card fd-guest-care311 ${guestPanels.birthdayCard}`} aria-label="Celebration planning">
  <div className="cardhead"><h3>Celebration planning</h3><span>{data?`${birthdays.length} BIRTHDAY STAY${birthdays.length===1?"":"S"}`:failed?"CLOUDBEDS UNAVAILABLE":"CONNECTING"}</span></div>
  {calendarDate&&<p className="policy">Birthday calendar date · {calendarDate} · America/Mexico_City</p>}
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
   {data&&!birthdays.length&&(phase==="CURRENT"||phase==="LAST_CONFIRMED")&&<p className="fd-empty311">No birthday occurs during a scheduled stay in the next {data.birthdayHorizonDays} days.</p>}
   {(!data||!birthdays.length&&phase==="INCOMPLETE")&&<p className="fd-empty311">{phase==="INCOMPLETE"?"Incomplete birthday evidence cannot establish a confirmed zero.":failed?"Celebration planning data is unavailable.":"Reading birthday stays and reservation parties…"}</p>}
  </div>
 {phase!=="CURRENT"&&(compactEvidence?<span role="status">{phase}</span>:<p role="status">{phase} · {message}</p>)}</section>;
}
