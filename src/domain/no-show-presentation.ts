import type {GuestCase} from "@/domain/types";

/** Evidence labels only: canonical category, obligations and source history are unchanged. */
export function guestCaseEvidenceLabel(row:Pick<GuestCase,"category"|"noShow">):string {
 if(row.category!=="No-show")return row.category;
 if(row.noShow?.detectionKind==="EXPLICIT_NO_SHOW")return "Cloudbeds-reported no-show";
 if(row.noShow?.detectionKind==="OVERDUE_NON_ARRIVAL")return "Overdue arrival — review required";
 return "Arrival follow-up — evidence incomplete";
}
