export type GuestReputationPulse={
  ok:true;
  hostelworld:null|{rating:number;scale:number;reviewCount:number;asOf:string;sourceStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE"};
  hostelworldStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE";
  hostelworldReadState:"AVAILABLE"|"NO_SNAPSHOT"|"UNAVAILABLE";
  reviewCountChange:ReviewCountChange;
};
export type ReviewCountChange={state:"AVAILABLE";net:number;fromDate:string;toDate:string}|{state:"NO_BASELINE"|"UNAVAILABLE";net:null;fromDate:null;toDate:string|null};
type CountSnapshot={reviewCount:number;observedDate:string};
const validCountSnapshot=(snapshot:CountSnapshot|null|undefined):snapshot is CountSnapshot=>Boolean(snapshot&&Number.isSafeInteger(snapshot.reviewCount)&&snapshot.reviewCount>=0&&/^\d{4}-\d{2}-\d{2}$/.test(snapshot.observedDate)&&Number.isFinite(Date.parse(`${snapshot.observedDate}T12:00:00Z`))&&new Date(`${snapshot.observedDate}T12:00:00Z`).toISOString().slice(0,10)===snapshot.observedDate);
/** An aggregate difference is a net count change, never an individual review feed. */
export function compareReviewCounts(latest:CountSnapshot|null|undefined,previous:CountSnapshot|null|undefined):ReviewCountChange{
  if(!validCountSnapshot(latest))return{state:"UNAVAILABLE",net:null,fromDate:null,toDate:null};
  if(!validCountSnapshot(previous)||previous.observedDate>=latest.observedDate)return{state:"NO_BASELINE",net:null,fromDate:null,toDate:latest.observedDate};
  return{state:"AVAILABLE",net:latest.reviewCount-previous.reviewCount,fromDate:previous.observedDate,toDate:latest.observedDate};
}
export type GuestSignalsPulse={
  ok:true;
  signals:{sourceStatus:"CURRENT"|"UNAVAILABLE";active:number|null;attention:number|null;strongest:null|{title:string;severity:string;status:string}};
};
