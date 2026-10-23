import type {KpiAssessment} from "@/domain/overview-kpi-performance";
import styles from "./OverviewKpiStatus.module.css";

export {default as kpiStatusStyles} from "./OverviewKpiStatus.module.css";

export function OverviewKpiStatus({assessment}:{assessment:KpiAssessment}){
 const {target,displayBand,status,label,reason,variancePct,evidence}=assessment;
 const variance=status!=="NEUTRAL"&&variancePct!==null?` · ${variancePct>0?"+":""}${variancePct.toFixed(1)}%`:"";
 const targetValue=target?.scope.unit==="MXN"?new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:2}).format(target.value):target?`${target.value} ${target.scope.unit}`:"";
 const bandValue=(value:number)=>assessment.scope.unit==="percent"?`${value}%`:`MX$${value.toLocaleString("en-US")}`;
 const bandDetail=displayBand?`Green > ${bandValue(displayBand.upper)} · Yellow ${bandValue(displayBand.lower)}–${displayBand.upper.toLocaleString("en-US")}${assessment.scope.unit==="percent"?"%":""} · Red < ${bandValue(displayBand.lower)}`:null;
 const detail=displayBand&&status!=="NEUTRAL"?bandDetail:target&&status!=="NEUTRAL"?`${target.phase==="INTRADAY"?"Expected by this time":"Closed-day target"} ${targetValue} · ${target.source} · effective ${target.effectiveFrom}`:reason;
 const title=[reason,`Service date: ${assessment.scope.date}`,`Evidence: ${evidence.freshness} · ${evidence.source} · ${evidence.asOf??"unconfirmed"}`,displayBand?`${bandDetail} · Owner approved ${displayBand.approvedOn} · ${displayBand.source}`:target?`Target source: ${target.source} · effective ${target.effectiveFrom}`:"No applicable target",assessment.warningBasis].filter(Boolean).join("\n");
 return <span className={styles.assessment} data-kpi-status={status} title={title}><span className={styles.label}>{label}{variance}</span><small className={styles.detail}>{detail}</small></span>;
}
