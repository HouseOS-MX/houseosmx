"use client";

import {useEffect,useMemo,useState} from "react";
import type {CloudbedsWorkQueue,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {workRisk} from "@/domain/cloudbeds-work";

type Forecast={current?:{temperature_2m:number;apparent_temperature:number;weather_code:number};daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]}};
type HouseSummary={ok:true;date:string;asOf?:string;counts:{arrivalUnits:number;departureUnits:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;vacantDirtyUnits:number}};
type HouseSourceState="CONNECTING"|"LIVE"|"SNAPSHOT"|"UNAVAILABLE";

type Props={
 house?:HouseSummary|null;
 houseSource?:HouseSourceState;
 houseConfirmedAt?:string|null;
 queue?:CloudbedsWorkQueue|null;
 work?:Record<string,CloudbedsWorkState>;
};

const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog / low visibility":code<=57?"Drizzle":code<=67?"Rain":code<=77?"Wintry precipitation":code<=82?"Rain showers":code<=86?"Heavy showers":"Thunderstorms";
const fmtTime=(value:string|null|undefined)=>{if(!value)return null;try{return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));}catch{return null;}};

export function DailyBriefingWeather({house=null,houseSource="CONNECTING",houseConfirmedAt=null,queue=null,work={}}:Props){
 const [forecast,setForecast]=useState<Forecast|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{const controller=new AbortController();fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,apparent_temperature,weather_code&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:controller.signal}).then(r=>{if(!r.ok)throw new Error("weather");return r.json()}).then(setForecast).catch(e=>{if(e?.name!=="AbortError")setFailed(true)});return()=>controller.abort()},[]);
 const date=useMemo(()=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(new Date()).toUpperCase(),[]);
 const rain=forecast?.daily?.precipitation_probability_max?.[0];
 const temp=forecast?.current?.temperature_2m;
 const high=forecast?.daily?.temperature_2m_max?.[0];
 const low=forecast?.daily?.temperature_2m_min?.[0];
 const weatherAction=rain!==undefined&&rain>=60?"Plan for rain today. Protect rooftop activities, keep the entrance dry, and make sure indoor common areas can absorb people.":rain!==undefined&&rain>=30?"Keep the rain backup ready for the rooftop and watch wet floors.":"Weather looks normal. No change to today’s plan.";
 const turnover=queue?.turnover.filter(x=>x.kind==="TURNOVER")??[];
 const urgent=turnover.filter(item=>(work[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,work[item.id]?.status??"OPEN")));
 const inspection=turnover.filter(item=>(work[item.id]?.status??"OPEN")==="SUBMITTED");
 const blockedArrivals=(queue?.arrivalReadiness??[]).filter(arrival=>arrival.kind==="ARRIVAL_READY"&&arrival.priority==="SAME_DAY_ARRIVAL"&&arrival.roomID&&turnover.some(t=>t.roomID===arrival.roomID&&(work[t.id]?.status??"OPEN")!=="VERIFIED"));
 const confirmedTime=fmtTime(houseConfirmedAt||house?.asOf);
 const sourceNote=houseSource==="SNAPSHOT"?`Last confirmed ${confirmedTime||"earlier today"} · verify any change that matters.`:null;
 return <div className="daily-command311">
  <div className="brief-weather311">
   <div className="brief-weather-date311"><span className="label">Today · CDMX</span><b>{date}</b>{sourceNote&&<small>{sourceNote}</small>}</div>
   <div className="brief-weather-now311"><span className="label">Weather</span><b>{failed?"Check weather manually":forecast?`${Math.round(temp!)}°C · ${weatherLabel(forecast.current?.weather_code)}`:"Checking weather…"}</b>{forecast&&<small>High {Math.round(high!)}° · Low {Math.round(low!)}° · Rain {rain}%</small>}</div>
   <div className="brief-weather-action311"><span className="label">What it means</span><p>{failed?"Confirm conditions before changing any weather-sensitive activity.":forecast?weatherAction:"Checking whether weather changes today’s plan…"}</p></div>
  </div>
  <div className="brief-weather311" style={{marginTop:8}}>
   <div className="brief-weather-date311"><span className="label">House now</span><b>{house?`${house.counts.inHouseGuests} guests · ${Math.round(house.counts.occupancyPct)}% booked`:houseSource==="UNAVAILABLE"?"House count unavailable":"Preparing house count…"}</b>{house&&<small>{house.counts.bookedUnits}/{house.counts.availableUnits} beds booked · {house.counts.occupiedUnits} occupied now</small>}</div>
   <div className="brief-weather-now311"><span className="label">Movement</span><b>{house?`${house.counts.arrivalUnits} arriving · ${house.counts.departureUnits} leaving`:houseSource==="UNAVAILABLE"?"Confirm at Front Desk":"Preparing arrivals and departures…"}</b>{house&&<small>{house.counts.pendingArrivalUnits} still to arrive · {house.counts.pendingDepartureUnits} still in house</small>}</div>
   <div className="brief-weather-action311"><span className="label">What needs attention</span><p>{!house?houseSource==="UNAVAILABLE"?"Confirm today’s arrivals, departures and cleaning load before assigning work.":"Preparing today’s house pressure…":urgent.length?`${urgent.length} turnover${urgent.length===1?" is":"s are"} already at risk. ${inspection.length} ${inspection.length===1?"is":"are"} waiting for inspection${blockedArrivals.length?`, and ${blockedArrivals.length} arrival${blockedArrivals.length===1?" is":"s are"} blocked`:""}. Give each one an owner now.`:house.counts.vacantDirtyUnits||house.counts.pendingDepartureUnits?`Cleaning can start with ${house.counts.vacantDirtyUnits} empty dirty bed${house.counts.vacantDirtyUnits===1?"":"s"} now. ${house.counts.pendingDepartureUnits} departure${house.counts.pendingDepartureUnits===1?" is":"s are"} still in house. Nothing is inside the immediate turnover risk window.`:"No immediate turnover pressure needs the room right now."}</p></div>
  </div>
 </div>;
}
