export type OverviewSourceState="CURRENT"|"PROVISIONAL"|"LAST_CONFIRMED"|"INCOMPLETE"|"UNAVAILABLE";
export type OverviewAttemptOutcome="SUCCESS"|"PARTIAL"|"FAILED";

export type OverviewSourceResult<T>={
 state:OverviewSourceState;
 value:T|null;
 lastConfirmedValue:T|null;
 lastConfirmedAt:string|null;
 lastAttemptAt:string|null;
 latestAttempt:OverviewAttemptOutcome|null;
 error:string;
};

export type OverviewSourceAttempt<T>=
 |{outcome:"SUCCESS";at:string;value:T;confirmedAt?:string}
 |{outcome:"PARTIAL";at:string;value?:T;confirmedAt?:string;error?:string}
 |{outcome:"FAILED";at:string;error:string;incomplete?:boolean};

export function emptyOverviewSource<T>():OverviewSourceResult<T>{
 return{state:"UNAVAILABLE",value:null,lastConfirmedValue:null,lastConfirmedAt:null,lastAttemptAt:null,latestAttempt:null,error:""};
}

/**
 * Keeps confirmed truth across weak refreshes. Only a complete successful attempt
 * becomes the new confirmed value; a successful zero is therefore authoritative.
 */
export function applyOverviewSourceAttempt<T>(previous:OverviewSourceResult<T>,attempt:OverviewSourceAttempt<T>):OverviewSourceResult<T>{
 if(attempt.outcome==='SUCCESS'&&attempt.confirmedAt!==undefined&&!Number.isFinite(Date.parse(attempt.confirmedAt)))return applyOverviewSourceAttempt(previous,{outcome:'FAILED',at:attempt.at,error:'Saved source confirmation time is unavailable.'});
 if(attempt.outcome==="SUCCESS")return{state:"CURRENT",value:attempt.value,lastConfirmedValue:attempt.value,lastConfirmedAt:attempt.confirmedAt??attempt.at,lastAttemptAt:attempt.at,latestAttempt:"SUCCESS",error:""};
 if(attempt.outcome==="PARTIAL"){
  if(attempt.confirmedAt&&"value" in attempt&&attempt.value!==undefined)return{state:"LAST_CONFIRMED",value:attempt.value,lastConfirmedValue:attempt.value,lastConfirmedAt:attempt.confirmedAt,lastAttemptAt:attempt.at,latestAttempt:"PARTIAL",error:attempt.error||"Latest refresh did not establish current source truth."};
  if(previous.lastConfirmedValue!==null)return{...previous,state:"LAST_CONFIRMED",value:previous.lastConfirmedValue,lastAttemptAt:attempt.at,latestAttempt:"PARTIAL",error:attempt.error||"Latest refresh was incomplete."};
  if("value" in attempt&&attempt.value!==undefined)return{...previous,state:"PROVISIONAL",value:attempt.value,lastAttemptAt:attempt.at,latestAttempt:"PARTIAL",error:attempt.error||"Latest refresh is provisional."};
  return{...previous,state:"INCOMPLETE",value:null,lastAttemptAt:attempt.at,latestAttempt:"PARTIAL",error:attempt.error||"Latest refresh was incomplete."};
 }
 if(previous.lastConfirmedValue!==null)return{...previous,state:"LAST_CONFIRMED",value:previous.lastConfirmedValue,lastAttemptAt:attempt.at,latestAttempt:"FAILED",error:attempt.error};
 return{...previous,state:attempt.incomplete?"INCOMPLETE":"UNAVAILABLE",value:null,lastAttemptAt:attempt.at,latestAttempt:"FAILED",error:attempt.error};
}

export function overviewFreshnessLabel(result:OverviewSourceResult<unknown>){
 if(result.state==="CURRENT")return result.lastConfirmedAt?`Current · confirmed ${formatOverviewTime(result.lastConfirmedAt)}`:"Current";
 if(result.state==="LAST_CONFIRMED"&&result.error==="Last confirmed · refreshing")return result.lastConfirmedAt?`Last confirmed ${formatOverviewTime(result.lastConfirmedAt)} · refreshing`:"Last confirmed · refreshing";
 if(result.state==="LAST_CONFIRMED")return result.lastConfirmedAt?`Last confirmed ${formatOverviewTime(result.lastConfirmedAt)} · latest refresh failed or incomplete`:"Last confirmed · latest refresh failed or incomplete";
 if(result.state==="PROVISIONAL")return"Provisional · complete source coverage not established";
 if(result.state==="INCOMPLETE")return"Incomplete · no confirmed value available";
 return"Unavailable · no confirmed value available";
}

function formatOverviewTime(value:string){
 return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}).format(new Date(value));
}
