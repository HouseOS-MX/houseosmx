"use client";
import type {FormHTMLAttributes} from "react";
import {StaffFieldsForm} from "./StaffFieldsForm";
import type {useStaffDraft} from "@/lib/use-staff-draft";

type Props=FormHTMLAttributes<HTMLFormElement>&{draft:ReturnType<typeof useStaffDraft>;permitted:boolean};
const editable=new Set(["actualContext","socialContext","note","fact","recommendation","plan","owner","readyBy","estimatedSpendMxn","actualSpendMxn","guestResponse","reason","celebrationDate","action","recognitionRecorded","preference","mandatoryPlanActionsComplete"]);
for(const fn of ["Front Desk","Bar","Activities","Management"]){
 editable.add("work:"+fn);editable.add("owner:"+fn);
}
export function BirthdayDraftForm(props:Props){return <StaffFieldsForm {...props} allowed={editable}/>;}
