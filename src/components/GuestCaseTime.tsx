import React from "react";
/** Presentation only: preserve legacy labels and retain the exact source timestamp. */
export function GuestCaseTime({value}:{value:string}) {
  const dated=/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
  const parsed=dated?new Date(value):null;
  if(!parsed||Number.isNaN(parsed.getTime()))return <span className="time">{value||"Time unavailable"}</span>;
  const date=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",day:"2-digit",month:"short",year:"numeric"}).format(parsed);
  const clock=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(parsed);
  return <time className="time" dateTime={value} title={value}><span>{date}</span><span>{clock} · CDMX</span></time>;
}
