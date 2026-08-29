"use client";

import { useEffect, useMemo, useState } from "react";

type Forecast={
  current?:{temperature_2m:number;apparent_temperature:number;weather_code:number};
  daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]};
};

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
  useEffect(()=>{
    const controller=new AbortController();
    fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,apparent_temperature,weather_code&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:controller.signal})
      .then(r=>{if(!r.ok)throw new Error("weather");return r.json()})
      .then(setForecast)
      .catch(e=>{if(e?.name!=="AbortError")setFailed(true)});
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
  return <div className="brief-weather311">
    <div className="brief-weather-date311"><span className="label">Today · CDMX</span><b>{date}</b></div>
    <div className="brief-weather-now311"><span className="label">Weather</span><b>{failed?"Weather unavailable":forecast?`${Math.round(temp!)}°C · ${weatherLabel(forecast.current?.weather_code)}`:"Loading live weather…"}</b>{forecast&&<small>High {Math.round(high!)}° · Low {Math.round(low!)}° · Rain {rain}%</small>}</div>
    <div className="brief-weather-action311"><span className="label">Operational consequence</span><p>{failed?"Live forecast could not be loaded. Weather-sensitive event decisions require manual confirmation.":forecast?operational:"Checking conditions before generating weather-sensitive priorities…"}</p></div>
    <small className="weather-source311">Weather data: Open-Meteo</small>
  </div>;
}
