const TZ="America/Mexico_City";

export function mexicoCalendarDate(value:Date|string){
  const date=value instanceof Date?value:new Date(value);
  if(Number.isNaN(date.getTime()))return null;
  return new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
}

/**
 * A snapshot for a past calendar date is complete only when it was captured
 * after that date closed in Mexico City. Intraday snapshots must be refreshed
 * before they can back a closed-day report, even when their TTL has not expired.
 */
export function isClosedParrotSnapshot(date:string,asOf:string,now=new Date()){
  const today=mexicoCalendarDate(now),capturedDate=mexicoCalendarDate(asOf);
  return Boolean(today&&capturedDate&&date<today&&capturedDate>date);
}
