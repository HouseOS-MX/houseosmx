import type {AccessProfile} from '@/config/access/permissions';

export type EomContext={
  period:string; from:string; to:string; dates:string[]; now:Date;
  profile:AccessProfile; role:string; userId:string;
  nights:Promise<ReadonlyMap<string,number>>;
};
export type EomMetric={label:string;value:string;note?:string;partial?:boolean};
export type EomRecommendation={finding:string;evidence:string;impact:string;action:string};
export type EomSection={
  id:'revenue'|'rooms'|'bar'|'events'|'profit'|'guests'|'operations'|'learning';
  title:string;
  headline:EomMetric;
  metrics:EomMetric[];
  source:string;
  recommendations?:EomRecommendation[];
};
export function missingMetric(label:string,note?:string):EomMetric{
  return {label,value:'Unavailable',partial:true,note};
}
export function mxn(amount:number){
  return 'MX$'+amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

export type OwnerReport={
  period:string;
  version:number;
  sections:EomSection[];
};
export type OwnerReportResponse={
  ok:true;
  periods:string[];
  report:OwnerReport|null;
};
export const ownerMonthPattern=/^20\d\d-(0[1-9]|1[012])$/;
export function monthName(period:string){
  return new Date(period+'-01T12:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
}
