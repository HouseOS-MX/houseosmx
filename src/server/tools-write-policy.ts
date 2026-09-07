import {hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";
import {isDeepStrictEqual} from "node:util";

const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const rows=(value:unknown)=>Array.isArray(value)?value.map(object):[];
// Postgres jsonb reorders object keys in commit receipts. Compare the facts,
// including array order, so an unchanged published policy is not a false edit.
const same=isDeepStrictEqual;
const policies:Record<string,readonly Permission[]>={
 scheduleStatus:["SCHEDULE_PUBLISH","SCHEDULE_UNPUBLISH"],scheduleAssignments:["SHIFT_CREATE","SHIFT_EDIT","SHIFT_DELETE","SHIFT_ASSIGN"],schedulePublications:["SCHEDULE_PUBLISH","SCHEDULE_UNPUBLISH"],
 people:[],retiredUserCodes:[], // canonical /api/people owns identity and capabilities
 calendarEvents:["EVENT_CREATE","EVENT_EDIT"],eventPlans:["EVENT_CREATE","EVENT_EDIT"],marketingItems:["TOOLS_MARKETING"],
 checklists:["STANDARD_CREATE","STANDARD_EDIT"],standards:["STANDARD_CREATE","STANDARD_EDIT"],trainingPrograms:["TRAINING_CREATE","TRAINING_EDIT"],trainingProgress:["TRAINING_COMPLETE","TRAINING_COMPETENCY_VERIFY","TRAINING_CERTIFY"],
 messageTemplates:["TOOLS_MARKETING"],maintenanceTickets:["MAINTENANCE_CREATE","MAINTENANCE_UPDATE","MAINTENANCE_ACCEPT","MAINTENANCE_COMPLETE","MAINTENANCE_ASSIGN","MAINTENANCE_VERIFY","MAINTENANCE_EVIDENCE_ADD","MAINTENANCE_REOPEN"],exportHistory:["REPORT_EXPORT","FINANCIAL_EXPORT"],
};

/** A page/view grant is not authority to replace the entire Tools document.
 * This transitional field policy rejects the whole unauthorized write, preserving
 * coupled fields atomically. Dedicated command APIs remain the target architecture.
 */
export function authorizeToolsWrite(before:unknown,after:unknown,profile:AccessProfile):string|null{
 const current=object(before),next=object(after);
 const has=(permission:Permission)=>hasPermission(profile,permission);
 const require=(permission:Permission)=>has(permission)?null:`Permission required: ${permission}.`;
 if(!Object.keys(current).length&&!has("SYSTEM_CONFIG_EDIT"))return "Initial Tools configuration requires SYSTEM_CONFIG_EDIT.";
 for(const [key,value] of Object.entries(next)){
  if(same(current[key],value))continue;
  // Initial deterministic property pack is an administrator-only bootstrap, not a staff action.
  if(!Object.keys(current).length&&has("SYSTEM_CONFIG_EDIT"))continue;
  if(key==="people"||key==="retiredUserCodes")return "People and permanent identities are server-owned. Use /api/people.";
  const permissions=policies[key];if(!permissions||!permissions.some(has))return `Unauthorized Tools field: ${key}. A Tools page grant does not authorize its data changes.`;
  if(["standards","checklists","calendarEvents","eventPlans","scheduleAssignments","maintenanceTickets"].includes(key)){
   if(!Array.isArray(value))return `Tools field ${key} must be an array.`;
   const oldRows=new Map(rows(current[key]).map(row=>[String(row.id),row]));
   const ids=new Set<string>();
   for(const row of rows(value)){
    if(typeof row.id!=="string"||!row.id||ids.has(row.id))return `${key} requires unique stable record ids.`;
    ids.add(row.id);const old=oldRows.get(row.id);if(same(old,row))continue;
    if(key==="standards"||key==="checklists"){
     const denied=require(old?"STANDARD_EDIT":"STANDARD_CREATE");if(denied)return denied;
     if(old?.status==="PUBLISHED"){
      const {status:_,...oldContent}=old;const {status:__,...newContent}=row;
      if(!same(oldContent,newContent))return "Published Standard/checklist content is immutable. Clone a new version rather than altering the accepted version.";
      if(row.status!=="PUBLISHED"&&row.status!=="ARCHIVED")return "Retire a published Standard explicitly; do not silently unpublish its history.";
     }
     if(row.status==="PUBLISHED"){const no=require("STANDARD_PUBLISH");if(no)return no;}
     if(row.status==="ARCHIVED"){const no=require("STANDARD_RETIRE");if(no)return no;}
    }else if(key==="calendarEvents"||key==="eventPlans"){
     const no=require(old?"EVENT_EDIT":"EVENT_CREATE");if(no)return no;
     if(row.status==="PUBLISHED"){const no=require("EVENT_PUBLISH");if(no)return no;}
     if(row.status==="ARCHIVED"){const no=require("EVENT_CANCEL");if(no)return no;}
    }else if(key==="scheduleAssignments"){
     const no=require(old?"SHIFT_EDIT":"SHIFT_CREATE");if(no)return no;
     if(row.status==="PUBLISHED"){const no=require("SCHEDULE_PUBLISH");if(no)return no;}
     if(old?.personId!==row.personId){const no=require("SHIFT_ASSIGN");if(no)return no;}
    }else if(key==="maintenanceTickets"){
     if(old&&old.status===row.status&&!has("MAINTENANCE_UPDATE")&&!has("MAINTENANCE_EVIDENCE_ADD")&&!has("MAINTENANCE_ASSIGN"))return "Permission required: MAINTENANCE_UPDATE.";
     if(!old){const no=require("MAINTENANCE_CREATE");if(no)return no;if(!["OPEN","ASSIGNED"].includes(String(row.status)))return "New Maintenance work cannot be created already complete.";}
     if(old&&old.status!==row.status){
      const permission:Permission=row.status==="VERIFIED"||row.status==="CLOSED"?"MAINTENANCE_VERIFY":row.status==="SUBMITTED"?"MAINTENANCE_COMPLETE":row.status==="ASSIGNED"?"MAINTENANCE_ASSIGN":old.status==="VERIFIED"||old.status==="CLOSED"?"MAINTENANCE_REOPEN":"MAINTENANCE_UPDATE";
      const no=require(permission);if(no)return no;
      if((row.status==="VERIFIED"&&old.status!=="SUBMITTED")||(row.status==="CLOSED"&&old.status!=="VERIFIED"))return "Maintenance must be submitted before independent verification.";
     }
     if(old?.assignedPersonId!==row.assignedPersonId){const no=require("MAINTENANCE_ASSIGN");if(no)return no;}
    }
   }
   for(const [id,old] of oldRows){
    if(ids.has(id))continue;
    if(key==="scheduleAssignments"){const no=require("SHIFT_DELETE");if(no)return no;}
    else return `Do not delete ${key} record ${id}. Retain history and use its explicit retirement/closure path (${String(old.status||"record")}).`;
   }
  }
  if(key==="trainingProgress"){
   // Certification changes access/capability and is never a learner self-write.
   const oldRows=new Map(rows(current[key]).map(row=>[row.id,row]));
   for(const row of rows(value))if(!same(oldRows.get(row.id),row)&&["CERTIFIED","VERIFIED"].includes(String(row.status))){const no=require("TRAINING_CERTIFY");if(no)return no;}
  }
 }
 // Omitted fields are preserved by the route, never interpreted as deletion.
 return null;
}
