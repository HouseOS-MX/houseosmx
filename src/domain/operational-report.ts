import {activeRequirement,type Requirement} from "@/domain/requirement";
import type {ToolsState,ReportType} from "@/domain/tools";
import type {RuntimeState} from "@/domain/types";

type Cell=string|number|null;
export type OperationalReportSection={title:string;rows:Record<string,Cell>[]};
export type OperationalReport={reportType:ReportType;operatingDate:string;generatedAt:string;mode:string;scope:string;sources:{name:string;status:string;detail:string}[];summary:Record<string,Cell>;attention:string[];sections:OperationalReportSection[]};
export function buildOperationalReport(input:{reportType:ReportType;house:Partial<RuntimeState>|null;tools:Partial<ToolsState>|null;requirements:Requirement[]|null;mode:string;generatedAt:string}):OperationalReport{
 const {reportType,mode,generatedAt}=input,house=input.house||{},tools=input.tools||{},requirements=input.requirements||[];
 const date=house.operatingDate||"Unknown",full=reportType==="DAILY_HOUSE"||reportType==="WEEKLY_HOUSE",sections:OperationalReportSection[]=[],attention:string[]=[];
 const selectedRequirements=requirements.filter(row=>full||reportType==="EVENT"&&row.source==="EVENT"||reportType==="GUEST_CARE"&&row.source==="GUEST"||reportType==="STANDARDS"&&Boolean(row.policy.standardId)||reportType==="LEARNING"&&row.status==="VERIFIED");
 const active=selectedRequirements.filter(activeRequirement);
 const people=new Map((tools.people||[]).map(person=>[person.id,person.name]));
 if(full||["EVENT","GUEST_CARE","STANDARDS","LEARNING"].includes(reportType))sections.push({title:"Canonical requirements",rows:selectedRequirements.map(row=>({ID:row.id,Source:row.source,Observation:row.observation,Outcome:row.requiredOutcome,Owner:row.assignedPersonId?people.get(row.assignedPersonId)||row.assignedPersonId:row.ownerFunction,Deadline:row.deadline||null,Status:row.status,Created:row.createdAt,Verified:row.verification?.verifiedAt||null,Verifier:row.verification?.verifiedBy||null,"Inspection result":row.verification?.reason||null,Evidence:row.evidenceIds.join("; ")}))});
 for(const row of active)attention.push(`${row.priority} · ${row.observation} · ${people.get(row.assignedPersonId||"")||row.ownerFunction} · ${row.deadline||"Deadline not defined"}`);
 if(full){
  const maintenance=tools.maintenanceTickets||[];
  sections.push({title:"Maintenance",rows:maintenance.map(row=>({ID:row.id,Issue:row.title,Area:row.area,Severity:row.severity,Owner:row.assignedPersonName||row.owner,Outcome:row.requiredOutcome||null,Deadline:row.assignmentDue||null,Status:row.status,Reported:row.reportedAt,Verifier:row.verifiedByName||row.verifiedById||null,"Verified at":row.verifiedAt||null,"Inspection result":row.verification||null,Evidence:row.evidence.join("; ")}))});
  for(const row of maintenance.filter(row=>row.status!=="CLOSED"&&row.status!=="VERIFIED"))if(!active.some(requirement=>requirement.maintenanceId===row.id))attention.push(`${row.severity} · ${row.title} · ${row.assignedPersonName||row.owner} · ${row.assignmentDue||"Deadline not defined"}`);
  const tasks=(house.tasks||[]).filter(row=>!row.requirementId);
  for(const row of tasks.filter(row=>row.status!=="VERIFIED"))attention.push(`${row.status} · ${row.title} · ${row.owner} · ${row.dueAt||"Deadline not defined"}`);
  sections.push({title:"Other recorded tasks",rows:tasks.map(row=>({ID:row.id,Task:row.title,Outcome:row.desiredOutcome,Owner:row.owner,Deadline:row.dueAt||null,Status:row.status,Verifier:row.verifier||null,Evidence:row.evidence?.join("; ")||null}))});
  sections.push({title:"House exceptions",rows:(house.exceptions||[]).map(row=>({ID:row.id,Issue:row.title,Detail:row.detail,Owner:row.owner,Outcome:row.outcome,Deadline:row.deadline||null,Status:row.status,Decision:row.decision||null}))});
 }
 if(full||reportType==="EVENT"||reportType==="LEARNING"){
  const events=tools.calendarEvents||[];
  sections.push({title:"Event results",rows:events.filter(event=>["EVENT","ACTIVITY"].includes(event.type)).map(event=>{
   const plan=tools.eventPlans?.find(row=>row.eventId===event.id),performance=plan?.performance;
   return{ID:event.id,Event:event.title,Date:event.date,Owner:event.owner,Status:event.status,"Plan status":plan?.status||null,Participants:performance?.participants??null,"Guests in house":performance?.guestsInHouse??null,Capacity:performance?.capacity??null,"Participation %":performance?.participants!=null&&performance.guestsInHouse?performance.participants/performance.guestsInHouse*100:null,"Capacity used %":performance?.participants!=null&&performance.capacity?performance.participants/performance.capacity*100:null,"Gross revenue MXN":performance?.eventRevenue??null,"Commission MXN":performance?.commissionAmount??null,"Net after commission MXN":performance?.eventRevenue!=null&&performance.commissionAmount!=null?performance.eventRevenue-performance.commissionAmount:null,"Result notes":performance?.notes||null,"Recorded at":performance?.recordedAt||null};
  })});
  sections.push({title:"Event department work",rows:(tools.eventPlans||[]).flatMap(plan=>(plan.departmentWork||[]).map(row=>({"Event ID":plan.eventId,"Plan ID":plan.id,"Plan status":plan.status,"Work ID":row.id,Department:row.department,Task:row.task,Owner:row.owner||null,"Days before":row.daysBefore??null,Status:row.status,Note:row.note||null})))});
  for(const plan of tools.eventPlans||[]){const event=events.find(row=>row.id===plan.eventId);if(plan.status!=="PUBLISHED"||event?.status!=="PUBLISHED")continue;for(const row of plan.departmentWork||[])if(row.status!=="DONE")attention.push(`${row.status} · ${event.title} · ${row.department}: ${row.task} · ${row.owner||"Owner not assigned"}`);}
 }
 if(full||reportType==="STAFFING")sections.push({title:"Published shifts",rows:(tools.scheduleAssignments||[]).filter(row=>row.status==="PUBLISHED").map(row=>({ID:row.id,Date:row.date,Function:row.function,Person:row.person,Start:row.start,End:row.end,Location:row.location}))});
 if(full||reportType==="GUEST_CARE")sections.push({title:"Guest care",rows:(house.guestCases||[]).map(row=>({ID:row.id,Guest:row.guest,Category:row.category,Owner:row.guestOwner,"Operational owner":row.opsOwner,Severity:row.severity,Status:row.status,"Guest outcome":row.guestOutcome||null,"Operational outcome":row.operationalOutcome||null,"Follow-up due":row.followUpDue||null}))});
 if(reportType==="MONEY"){
  sections.push({title:"Payment requests",rows:(house.payments||[]).map(row=>({ID:row.id,Vendor:row.vendor,Purpose:row.purpose,Owner:row.owner,Amount:row.amount,Status:row.status,Due:row.due,Proof:row.proof?.join("; ")||null}))});
  sections.push({title:"Cash custody",rows:(house.cashRequests||[]).map(row=>({ID:row.id,Requestor:row.requestor,Purpose:row.purpose,Released:row.cashReleased,Receipts:row.receipts,Returned:row.cashReturned,Variance:row.cashReleased-row.receipts-row.cashReturned,Status:row.status,Due:row.dueAt}))});
 }
 if(reportType==="STANDARDS")sections.push({title:"Published standards",rows:(tools.standards||[]).filter(row=>row.status==="PUBLISHED").map(row=>({ID:row.id,Standard:row.title,Version:row.version,Area:row.area,Owner:row.owner,Criteria:row.criteria.join("; "),Evidence:row.evidence,Verifier:row.verifier}))});
 const sources=[{name:"House operating records",status:input.house?"AVAILABLE":"UNAVAILABLE",detail:"Current retained tasks, guest care and operating records."},{name:"Tools operating records",status:input.tools?"AVAILABLE":"UNAVAILABLE",detail:"Current retained plans, maintenance, roster and recorded event results."},{name:"Canonical requirements",status:input.requirements?requirements.length>=1000?"BOUNDED":"AVAILABLE":"UNAVAILABLE",detail:requirements.length>=1000?"Limited to the latest 1,000 records; additional history may exist.":"Retained requirements including completed outcomes."},{name:"External financial and guest source totals",status:"NOT_QUERIED",detail:"Use the dated Financial or Bar source report for upstream totals. This report does not treat absent source data as zero."}];
 for(const source of sources)if(["UNAVAILABLE","BOUNDED"].includes(source.status))attention.unshift(`${source.name}: ${source.status}. ${source.detail}`);
 const unlinkedGuests=(full||reportType==="GUEST_CARE")?(house.guestCases||[]).filter(row=>row.status!=="RESOLVED"&&!active.some(requirement=>requirement.guestCaseId===row.id)):[];
 const unlinkedExceptions=full?(house.exceptions||[]).filter(row=>row.status!=="RESOLVED"&&!active.some(requirement=>requirement.source==="EXCEPTION"&&requirement.sourceRef===row.id)):[];
 for(const row of unlinkedGuests)attention.push(`${row.severity} · ${row.category} · ${row.guest} · ${row.guestOwner} · ${row.followUpDue||"Follow-up due not defined"}`);
 for(const row of unlinkedExceptions)attention.push(`${row.severity} · ${row.title} · ${row.owner} · ${row.deadline||"Deadline not defined"}`);
 const missing=sources.some(source=>source.status==="UNAVAILABLE"||source.status==="BOUNDED");
 const unlinkedMaintenance=full?(tools.maintenanceTickets||[]).filter(row=>!["CLOSED","VERIFIED"].includes(row.status)&&!active.some(requirement=>requirement.maintenanceId===row.id)).length:0;
 const unlinkedTasks=full?(house.tasks||[]).filter(row=>!row.requirementId&&row.status!=="VERIFIED").length:0;
 const departmentOpen=full||reportType==="EVENT"?(tools.eventPlans||[]).filter(plan=>plan.status==="PUBLISHED"&&tools.calendarEvents?.some(event=>event.id===plan.eventId&&event.status==="PUBLISHED")).reduce((sum,plan)=>sum+(plan.departmentWork||[]).filter(row=>row.status!=="DONE").length,0):0;
 return{reportType,operatingDate:date,generatedAt,mode,scope:"Current retained operational snapshot, including dated completed records and open carry-forward. This is not a reconstruction of a historical week.",sources,summary:{"Report status":missing?"INCOMPLETE":"RECORDED",Mode:mode,"Open recorded work":missing?null:active.length+unlinkedMaintenance+unlinkedTasks+departmentOpen+unlinkedGuests.length+unlinkedExceptions.length,"Open department plan work":input.tools?departmentOpen:null,"Open canonical outcomes":input.requirements?active.length:null,"Verified canonical outcomes":input.requirements?selectedRequirements.filter(row=>row.status==="VERIFIED").length:null,"Attention items":new Set(attention).size,"Record rows":sections.reduce((sum,section)=>sum+section.rows.length,0)},attention:[...new Set(attention)],sections};
}

export function operationalReportCsv(report:OperationalReport){
 const quote=(value:Cell)=>{const safe=typeof value==="string"&&/^[\s]*[=+@-]/.test(value)?"'"+value:value;return '"'+String(safe??"").replaceAll('"','""')+'"';};
 const rows:Cell[][]=[["Report",report.reportType],["Operating date",report.operatingDate],["Generated",report.generatedAt],["Mode",report.mode],["Scope",report.scope],[],["Metric","Value"],...Object.entries(report.summary),[],["Source","Status","Coverage"],...report.sources.map(source=>[source.name,source.status,source.detail]),[],["Attention"],...report.attention.map(item=>[item])];
 for(const section of report.sections){rows.push([],[section.title]);const keys=[...new Set(section.rows.flatMap(row=>Object.keys(row)))];rows.push(keys,...section.rows.map(row=>keys.map(key=>row[key]??null)));}
 return rows.map(row=>row.map(quote).join(",")).join("\r\n");
}
