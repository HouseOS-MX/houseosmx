import {guestCaseEvidenceLabel} from "@/domain/no-show-presentation";
import React from "react";
import type {GuestCase} from "@/domain/types";
import {noShowCurrentAssessment,type NoShowCurrentContext,type NoShowCurrentAssessment} from '@/domain/no-show-current';

/** Presentation of retained evidence only; never changes case obligations or PMS truth. */
export default function NoShowSourceContext({row,context,assessment:provided}:{row:GuestCase;context?:NoShowCurrentContext;assessment?:NoShowCurrentAssessment}){
 if(row.category!=="No-show")return null;
 const control=row.noShow;
 const status=control?.sourceStatus?.trim()||"UNKNOWN";
 const labels:Record<string,string>={checked_in:"Checked in",checked_out:"Checked out",no_show:"No-show",canceled:"Cancelled",cancelled:"Cancelled",confirmed:"Confirmed"};
 const observed=control?.lastObservedAt||control?.observedAt;
 const validTime=Boolean(observed&&/^\d{4}-\d{2}-\d{2}T/.test(observed)&&Number.isFinite(Date.parse(observed)));
 const retained=["checked_in","checked_out","canceled","cancelled"].includes(status);
 const assessment=provided||(context?noShowCurrentAssessment(row,context):null);
 return <div className="policy" data-no-show-source-context>
  {assessment&&<div><strong>{assessment.state==='RETAINED'?'Retained outcome follow-up':assessment.sourceConflict?'Source inconsistent — review required':assessment.state==='UNCERTAIN'?'Current arrival status uncertain':'Current arrival concern'}</strong> · {assessment.reason}</div>}
  <b>{guestCaseEvidenceLabel(row)}</b>
  {control?.detectionKind==="OVERDUE_NON_ARRIVAL"&&<div>Inferred from the reservation date and recorded status, not proof of physical absence. Confirm arrival or extension history before recording the outcome.</div>}
  <div>Recorded Cloudbeds status: {labels[status]||status}</div>
  <div>Last observed: {validTime?<time dateTime={observed}>{new Date(observed!).toLocaleString("en-US",{timeZone:"America/Mexico_City",year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})} Mexico City</time>:"Unavailable"}. Current synchronization is not confirmed by this case record.</div>
  {retained&&<div>{row.status==="RESOLVED"?"Historical case and resolution evidence retained.":"The source status changed. The case remains open for explicit review of contact, payment, inventory and reservation outcomes."}</div>}
 </div>;
}
