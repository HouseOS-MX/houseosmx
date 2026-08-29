"use client";

import { useEffect, useMemo, useState } from "react";

type Forecast={current?:{temperature_2m:number;apparent_temperature:number;weather_code:number};daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]}};
type CloudbedsSummary={ok:true;date:string;asOf:string;counts:{arrivals:number;departures:number;arrivalUnits:number;pendingArrivalUnits:number;departureUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;configuredBedCapacity:number;liveRoomUnits:number;occupancyPct:number;occupancyEstimated:boolean;housekeepingAvailable:boolean;dirtyUnits:number;vacantDirtyUnits:number}};
const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog / low visibility":code<=57?"Drizzle":code<=67?"Rain":code<=77?"Wintry precipitation":code<=82?"Rain showers":code<=86?"Heavy showers":"Thunderstorms";

export function DailyBriefingWeather(){
 const [forecast,setForecast]=useState<Forecast|null>(null);const [failed,setFailed]=useState(false);const [cloudbeds,setCloudbeds]=useState<CloudbedsSummary|null>(null);const [cloudbedsError,setCloudbedsError]=useState(false);
 useEffect(()=>{const controller=new AbortController();fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,apparent_temperature,weather_code&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:controller.signal}).then(r=>{if(!r.ok)throw new Error("weather");return r.json()}).then(setForecast).catch(e=>{if(e?.name!=="AbortError")setFailed(true)});fetch("/api/integrations/cloudbeds/today",{signal:controller.signal,cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error("cloudbeds");return j}).then(setCloudbeds).catch(e=>{if(e?.name!=="AbortError")setCloudbedsError(true)});return()=>controller.abort()},[]);
 const date=useMemo(()=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(new Date()).toUpperCase(),[]);const rain=forecast?.daily?.precipitation_probability_max?.[0];const temp=forecast?.current?.temperature_2m;const high=forecast?.daily?.temperature_2m_max?.[0];const low=forecast?.daily?.temperature_2m_min?.[0];
 const weatherAction=rain!==undefined&&rain>=60?"Rain plan active · protect rooftop programming, entrance slip control, umbrellas and indoor common-area capacity.":rain!==undefined&&rain>=30?"Weather watch · keep rooftop contingency and wet-floor controls ready.":"Normal weather posture · no material intervention indicated.";
 const pressure=cloudbeds?cloudbeds.counts.pendingDepartureUnits+cloudbeds.counts.vacantDirtyUnits:0;
 return <div className="daily-command311">
  <div className="brief-weather311">
   <div className="brief-weather-date311"><span className="label">Today · CDMX</span><b>{date}</b><small>{cloudbeds?`PMS refreshed ${new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}).format(new Date(cloudbeds.asOf))}`:"Connecting live sources…"}</small></div>
   <div className="brief-weather-now311"><span className="label">Conditions</span><b>{failed?"Weather unavailable":forecast?`${Math.round(temp!)}°C · ${weatherLabel(forecast.current?.weather_code)}`:"Loading weather…"}</b>{forecast&&<small>High {Math.round(high!)}° · Low {Math.round(low!)}° · Rain {rain}%</small>}</div>
   <div className="brief-weather-action311"><span className="label">Weather posture</span><p>{failed?"Manual weather confirmation required before weather-sensitive decisions.":forecast?weatherAction:"Checking conditions…"}</p></div>
  </div>
  <div className="brief-weather311" style={{marginTop:8}}>
   <div className="brief-weather-date311"><span className="label">House now · Cloudbeds</span><b>{cloudbedsError?"PMS OFFLINE":cloudbeds?`${cloudbeds.counts.occupancyPct}% OCCUPIED / BOOKED`:"Loading house state…"}</b>{cloudbeds&&<small>{cloudbeds.counts.bookedUnits}/{cloudbeds.counts.availableUnits} booked · {cloudbeds.counts.occupiedUnits} physically occupied</small>}</div>
   <div className="brief-weather-now311"><span className="label">Movement</span><b>{cloudbeds?`${cloudbeds.counts.arrivalUnits} IN · ${cloudbeds.counts.departureUnits} OUT`:cloudbedsError?"Manual PMS check":"Reading Cloudbeds…"}</b>{cloudbeds&&<small>{cloudbeds.counts.pendingArrivalUnits} arrivals pending · {cloudbeds.counts.pendingDepartureUnits} departures pending</small>}</div>
   <div className="brief-weather-action311"><span className="label">Immediate pressure</span><p>{cloudbedsError?"Cloudbeds is unavailable. Do not infer guest movement or occupancy.":cloudbeds?pressure?`${cloudbeds.counts.vacantDirtyUnits} vacant dirty can be worked now. ${cloudbeds.counts.pendingDepartureUnits} departures remain in-house. Protect same-day arrival inventory first.`:"No immediate turnover pressure detected from current PMS state.":"Calculating operating pressure…"}</p></div>
  </div>
  <div className="weather-source311">LIVE SOURCES · Open-Meteo weather · Cloudbeds PMS {cloudbeds&&<>· <a href="/operations/cloudbeds">open PMS detail →</a></>}</div>
 </div>;
}
