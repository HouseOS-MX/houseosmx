import type {ToolFunction} from "@/domain/tools";

/** Only Mario-approved scheduling policy belongs here. Historical rosters are not policy.
 * The client summary and server publish gate use the same configuration.
 * Weekdays: Sunday=0 through Saturday=6. Earlier end clock spans midnight. */
export interface ScheduleCoverageRule {
 id:string; source:string; department:ToolFunction; weekdays:readonly number[];
 start:string; end:string; minimumPeople:number; requiredPosition?:string;
 severity:"BLOCKER"|"WARNING"|"INFORM";
 eligibleFunctions?:readonly ToolFunction[];
 eligibleStaffType?:"STAFF"|"VOLUNTEER";
 /** Exact-time legacy rows remain visible/covering without rewriting their fields. */
 allowLegacyTimeMatch?:boolean;
}
export const governedScheduleCoverageRules:readonly ScheduleCoverageRule[]=[];
