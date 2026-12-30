export type ReviewIssue = {
 key:string;
 severity:'critical'|'warning';
 message:string;
 target:'task'|'timing'|'stage'|'owner'|'workstreamOwner'|'add'|'contingencies'|'promise'|'measure'|'security'|'audience'|'lead'|'basics'|'plan';
 rowId?:string;
 suggestedStage?:'prep'|'flight'|'live'|'after';
};
