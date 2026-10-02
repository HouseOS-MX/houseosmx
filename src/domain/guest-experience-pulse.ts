export type GuestReputationPulse={
  ok:true;
  hostelworld:null|{rating:number;scale:number;reviewCount:number;asOf:string;sourceStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE"};
  hostelworldStatus:"CURRENT"|"AGING"|"STALE"|"UNAVAILABLE";
  hostelworldReadState:"AVAILABLE"|"NO_SNAPSHOT"|"UNAVAILABLE";
};
export type GuestSignalsPulse={
  ok:true;
  signals:{sourceStatus:"CURRENT"|"UNAVAILABLE";active:number|null;attention:number|null;strongest:null|{title:string;severity:string;status:string}};
};
