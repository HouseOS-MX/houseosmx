// Calendar readers only need Mexico City time, without the checklist builders.
export type RecurrenceClock={date:string;time:string;iso:string};

export function mexicoCityClock(now=new Date()):RecurrenceClock{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now);
  const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(row=>row.type===type)?.value||"";
  return{date:`${part("year")}-${part("month")}-${part("day")}`,time:`${part("hour")}:${part("minute")}`,iso:now.toISOString()};
}
