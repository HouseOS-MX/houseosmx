export type IncidentTime={precision:'exact'|'estimated'|'unknown',at?:string};
export type Intake={
 risk:'yes'|'unsure'|'no'|'unknown';
 happened:IncidentTime;
 received:IncidentTime;
 receivedBy:string;
 reportedBy:string;
 channel:string;
 firstAction:string;
 alertId?:string;
};
export type PublicAlert={
 id:string;
 kind:string;
 location:string;
 raisedAt:string;
 raisedBy:string;
 caseId?:string;
 ack?:{by:string,at:string};
};
export type SafetyEvent={id:string,action:string,by:string,at:string,note?:string,when?:IncidentTime};
export const alertKinds=['Safety','Bed Bugs','Guest conduct','Critical','Risk assessment'] as const;
export type AlertKind=typeof alertKinds[number];

/** Same rules before filing and on the server. A "no" cannot downgrade a mandatory response. */
export function alertKind(input:{category:string,severity:string,policyLevel?:number|null,risk?:string}):AlertKind|null {
 if(input.category==='Bed Bugs')return 'Bed Bugs';
 if(input.category==='Safety')return 'Safety';
 if(input.category==='Guest Conduct & Safety'&&(input.policyLevel??0)>=3)return 'Guest conduct';
 if(input.severity==='critical')return 'Critical';
 if(input.risk==='yes')return 'Safety';
 if(input.risk==='unsure')return 'Risk assessment';
 return null;
}
