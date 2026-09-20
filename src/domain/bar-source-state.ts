export type BarSourceState="LIVE"|"PROVISIONAL"|"CLOSED"|"LAST CONFIRMED"|"INCOMPLETE"|"UNAVAILABLE";

export type BarSourceEvidence={
  serviceDate:string;
  today:string;
  hasValues:boolean;
  archiveConfirmed?:boolean;
  latestRefreshSucceeded?:boolean;
  latestRefreshComplete?:boolean;
  retainedSnapshot?:boolean;
  sourceAvailable?:boolean;
};

/**
 * One source-state contract for every Bar surface. Values and their authority
 * are deliberately separate: a usable retained snapshot stays visible while
 * an archive is pending, but it is never promoted to a closed-day fact.
 */
export function resolveBarSourceState(evidence:BarSourceEvidence):BarSourceState{
  if(evidence.archiveConfirmed)return"CLOSED";
  if(!evidence.hasValues)return evidence.sourceAvailable===false?"UNAVAILABLE":"INCOMPLETE";
  if(evidence.latestRefreshSucceeded===false)return"LAST CONFIRMED";
  if(evidence.serviceDate===evidence.today)return evidence.latestRefreshComplete===false?"INCOMPLETE":"LIVE";
  if(evidence.retainedSnapshot)return"PROVISIONAL";
  return"LAST CONFIRMED";
}

export function barSourceStateMessage(state:BarSourceState,date:string){
  switch(state){
    case"LIVE":return"Live Parrot intraday data";
    case"PROVISIONAL":return`Yesterday provisional — awaiting closed-day archive · ${date}`;
    case"CLOSED":return`Closed-day Parrot archive · ${date}`;
    case"LAST CONFIRMED":return`Last confirmed Parrot values · latest refresh unavailable · ${date}`;
    case"INCOMPLETE":return`Parrot data incomplete for ${date}; no trustworthy total is available`;
    case"UNAVAILABLE":return`Parrot source unavailable for ${date}; no trustworthy value is available`;
  }
}

export const barSourceHasUsableValues=(state:BarSourceState)=>state==="LIVE"||state==="PROVISIONAL"||state==="CLOSED"||state==="LAST CONFIRMED";
export const barSourceIsClosed=(state:BarSourceState)=>state==="CLOSED";
