/** Same immutable identity and snapshots used by the B2A audit ledger.
 * Names/codes are presentation only; neither may resolve a historical person. */
export type HumanActorAttribution={
 actorUserId:string;
 actorPersonId?:string;
 actorName:string;
 actorUserCode:string;
 actorRole:string;
};
export interface HumanAttributed{
 /** Keys describe the action, never the subject/assignee or a functional owner. */
 humanAttribution?:Record<string,HumanActorAttribution>;
}
export function humanAttributionOf(value:unknown):HumanAttributed{
 const row=value&&typeof value==='object'&&!Array.isArray(value)?value as HumanAttributed:null;
 return row?.humanAttribution?{humanAttribution:row.humanAttribution}:{};
}
/** This read has deliberately no directory/code lookup. */
export function historicalActorSnapshot(actor?:HumanActorAttribution,legacyName?:string,legacyCode?:string){
 if(actor)return{userId:actor.actorUserId,personId:actor.actorPersonId,name:actor.actorName,userCode:actor.actorUserCode,role:actor.actorRole,kind:'IMMUTABLE' as const};
 return{name:legacyName,userCode:legacyCode,kind:legacyCode?'LEGACY CODE SNAPSHOT' as const:'LEGACY SNAPSHOT' as const};
}
