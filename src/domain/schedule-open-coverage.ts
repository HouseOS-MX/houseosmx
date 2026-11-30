import type {ScheduleIssue} from './schedule-roster';

/** A reviewed exception acknowledges missing coverage, never assignment integrity. */
export type ScheduleOpenCoverage={version:1;issues:string[]};
export function requiredOpenCoverage(issues:ScheduleIssue[]):string[]{
 return issues.filter(issue=>issue.kind==='COVERAGE'&&issue.severity==='BLOCKER').map(issue=>issue.message).sort();
}
export function matchesOpenCoverage(value:unknown,issues:ScheduleIssue[]):value is ScheduleOpenCoverage{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const proof=value as Record<string,unknown>,expected=requiredOpenCoverage(issues);
 return Object.keys(proof).length===2&&proof.version===1&&Array.isArray(proof.issues)&&expected.length>0&&proof.issues.length===expected.length&&proof.issues.every((message,index)=>typeof message==='string'&&message===expected[index]);
}
export function unacknowledgedScheduleBlockers(issues:ScheduleIssue[],acknowledgement?:unknown):ScheduleIssue[]{
 const acknowledged=matchesOpenCoverage(acknowledgement,issues);
 return issues.filter(issue=>issue.severity==='BLOCKER'&&!(acknowledged&&issue.kind==='COVERAGE'));
}
