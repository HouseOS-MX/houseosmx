export type BarInHousePopulation={
 date:string;count:number|null;asOf:string|null;validUntil:string|null;
 state:'CURRENT'|'INCOMPLETE'|'LAST_CONFIRMED'|'UNAVAILABLE'|'RESTRICTED';
};
export type BarGuestYield={
 date:string;value:number|null;state:'PROVISIONAL'|'UNAVAILABLE'|'RESTRICTED';reason:string;
 population:BarInHousePopulation;salesAsOf:string|null;validUntil:string|null;
};
export const barGuestDate=(now:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
export const unavailableBarPopulation=(date:string,state:BarInHousePopulation['state']='UNAVAILABLE',asOf:string|null=null):BarInHousePopulation=>({date,count:null,asOf,validUntil:null,state});
export const unavailableBarGuestYield=(date:string,reason='Saved sources unavailable'):BarGuestYield=>({date,value:null,state:'UNAVAILABLE',reason,population:unavailableBarPopulation(date),salesAsOf:null,validUntil:null});

/** Presentation expiry only: never renew a server confirmation or make a request. */
export function currentBarGuestYield(value:BarGuestYield|undefined,now:number,requestFailed=false):BarGuestYield{
 const date=barGuestDate(now);
 if(!value||value.date!==date)return unavailableBarGuestYield(date);
 if(value.state==='RESTRICTED')return value;
 const countCurrent=value.population.state==='CURRENT'&&Date.parse(value.population.validUntil??'')>=now;
 const population=requestFailed?unavailableBarPopulation(date,'UNAVAILABLE',value.population.asOf):value.population.state==='CURRENT'&&!countCurrent?unavailableBarPopulation(date,'LAST_CONFIRMED',value.population.asOf):value.population;
 if(requestFailed)return{...value,value:null,state:'UNAVAILABLE',reason:'Latest saved-source read failed',population};
 if(value.state==='PROVISIONAL'&&(!countCurrent||Date.parse(value.validUntil??'')<now))return{...value,value:null,state:'UNAVAILABLE',reason:'Source confirmation expired',population};
 return population===value.population?value:{...value,population};
}
