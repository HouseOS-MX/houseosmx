export type BarGuestYield={date:string;value:number|null;state:'AVAILABLE'|'UNAVAILABLE'|'RESTRICTED';reason:string;uniqueGuests:number|null;populationConfirmedAt:string|null;salesConfirmedAt:string|null};
export const barGuestDate=(now:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
export const yesterdayBarGuestDate=(now:number)=>new Date(Date.parse(`${barGuestDate(now)}T12:00:00Z`)-86_400_000).toISOString().slice(0,10);
export const unavailableBarGuestYield=(date:string,reason='Exact closed-day unique guest population unavailable',restricted=false):BarGuestYield=>({date,value:null,state:restricted?'RESTRICTED':'UNAVAILABLE',reason,uniqueGuests:null,populationConfirmedAt:null,salesConfirmedAt:null});

/** Closed facts never renew original source clocks or become live estimates. */
export function currentBarGuestYield(value:BarGuestYield|undefined,now:number,requestFailed=false):BarGuestYield{
 const date=yesterdayBarGuestDate(now);
 if(requestFailed)return unavailableBarGuestYield(date,'Latest saved-source read failed');
 if(!value||value.date!==date)return unavailableBarGuestYield(date);
 return value;
}
