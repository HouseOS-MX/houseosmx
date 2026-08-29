"use client";

import { useEffect, useMemo, useState } from "react";

type Forecast={
  current?:{temperature_2m:number;apparent_temperature:number;weather_code:number};
  daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]};
};
type CloudbedsSummary={ok:true;date:string;asOf:string;counts:{arrivals:number;departures:number;arrivalUnits:number;pendingArrivalUnits:number;departureUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;configuredBedCapacity:number;liveRoomUnits:number;occupancyPct:number;occupancyEstimated:boolean;housekeepingAvailable:boolean;dirtyUnits:number;vacantDirtyUnits:number}};

const weatherLabel=(code?:number)=>{
  if(code===undefined)return "Weather unavailable";
  if(code===0)return "Clear";
  if(code<=3)return "Partly cloudy";
  if(code<=48)return "Fog / low visibility";
  if(code<=57)return "Drizzle";
  if(code<=67)return "Rain";
  if(code<=77)return "Wintry precipitation";
  if(code<=82)return "Rain showers";
  if(code<=86)return "Heavy showers";
  return "Thunderstorms";
};

export function DailyBriefingWeather(){
  const [forecast,setForecast]=useState<Forecast|null>(null);
  const [failed,setFailed]=useState(false);
  const [cloudbeds,setCloudbeds]=useState<CloudbedsSummary|null>(null);
  const [cloudbedsError,setCloudbedsError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,apparent_temperature,weather_code&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:controller.signal})
      .then(r=>{if(!r.ok)throw new Error("weather");return r.json()})
      .then(setForecast)
      .catch(e=>{if(e?.name!=="AbortError")setFailed(true)});
    fetch("/api/integrations/cloudbeds/today",{signal:controller.signal,cache:"no-store"})
      .then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error("cloudbeds");return j})
      .then(setCloudbeds)
      .catch(e=>{if(e?.name!=="AbortError")setCloudbedsError(true)});
    return()=>controller.abort();
  },[]);
  const date=useMemo(()=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(new Date()).toUpperCase(),[]);
  const rain=forecast?.daily?.precipitation_probability_max?.[0];
  const temp=forecast?.current?.temperature_2m;
  const high=forecast?.daily?.temperature_2m_max?.[0];
  const low=forecast?.daily?.temperature_2m_min?.[0];
  const operational=rain!==undefined&&rain>=60
    ? "Rain risk is operationally material: protect rooftop contingency, entrance slip control, umbrellas and indoor common-area capacity."
    : rain!==undefined&&rain>=30
      ? "Weather watch: keep rooftop contingency and wet-floor controls ready."
      : "No material weather intervention is indicated; continue normal outdoor-event readiness.";
  return <>
    <div className="brief-weather311">
      <div className="brief-weather-date311"><span className="label">Today · CDMX</span><b>{date}</b></div>
      <div className="brief-weather-now311"><span className="label">Weather</span><b>{failed?"Weather unavailable":forecast?`${Math.round(temp!)}°C · ${weatherLabel(forecast.current?.weather_code)}`:"Loading live weather…"}</b>{forecast&&<small>High {Math.round(high!)}° · Low {Math.round(low!)}° · Rain {rain}%</small>}</div>
      <div className="brief-weather-action311"><span className="label">Operational consequence</span><p>{failed?"Live forecast could not be loaded. Weather-sensitive event decisions require manual confirmation.":forecast?operational:"Checking conditions before generating weather-sensitive priorities…"}</p></div>
      <small className="weather-source311">Weather data: Open-Meteo</small>
    </div>
    <div className="brief-weather311" style={{marginTop:8}}>
      <div className="brief-weather-date311"><span className="label">Cloudbeds · live PMS</span><b>{cloudbedsError?"PMS unavailable":cloudbeds?`${cloudbeds.counts.occupancyPct}% OCCUPANCY${cloudbeds.counts.occupancyEstimated?" · EST":""}`:"Loading live house state…"}</b>{cloudbeds&&<small>{cloudbeds.counts.bookedUnits} booked / {cloudbeds.counts.availableUnits} available units · {cloudbeds.counts.occupiedUnits} currently occupied</small>}</div>
      <div className="brief-weather-now311"><span className="label">Guest movement</span><b>{cloudbeds?`${cloudbeds.counts.arrivalUnits} arrivals · ${cloudbeds.counts.departureUnits} departures`:cloudbedsError?"Manual PMS check required":"Reading Cloudbeds…"}</b>{cloudbeds&&<small>{cloudbeds.counts.pendingArrivalUnits} arrivals pending · {cloudbeds.counts.pendingDepartureUnits} departures pending · {cloudbeds.counts.vacantDirtyUnits} vacant dirty</small>}</div>
      <div className="brief-weather-action311"><span className="label">Operational consequence</span><p>{cloudbedsError?"House OS cannot read Cloudbeds right now. Do not infer occupancy or guest movement from simulated values.":cloudbeds?`${cloudbeds.counts.departureUnits} departing accommodation units create turnover demand; ${cloudbeds.counts.arrivalUnits} arriving units create readiness demand. Prioritize the ${cloudbeds.counts.pendingDepartureUnits} departures still in house and any same-day unit reuse before Reception releases inventory.`:"Building the live arrival, departure and occupancy picture…"}</p></div>
      <small className="weather-source311"><a href="/operations/cloudbeds">Open Cloudbeds live →</a></small>
    </div>
  </>;
}
