/** Readiness classification only. Never changes source or Requirement status.
 * Inputs must come from authoritative server-side evidence, not client claims.
 * UNKNOWN is deliberately not equivalent to absence of an obligation. */
export interface LegacyVerificationEvidence {
  sourceRef:string;
  sourceTerminal:boolean;
  activity:"ACTIVE"|"INACTIVE"|"UNKNOWN";
  obligations:"OPEN"|"CLEAR"|"UNKNOWN";
  missingEvidence:"HISTORICAL_ONLY"|"CURRENT"|"UNKNOWN";
  standardProtection:"CURRENT"|"NOT_CURRENT"|"UNKNOWN";
  /** Canonical evidence references supporting each negative assertion. */
  provenance:{activity?:string;obligations?:string;missingEvidence?:string;standardProtection?:string};
}
export function classifyLegacyVerificationDebt(evidence:LegacyVerificationEvidence){
  const {sourceRef}=evidence;
  if(!evidence.sourceTerminal||evidence.activity==="ACTIVE"||evidence.obligations==="OPEN"||evidence.missingEvidence==="CURRENT"||evidence.standardProtection==="CURRENT"){
    return{sourceRef,treatment:"OPERATIONALLY_ACTIVE" as const,reason:"A current source, activity, obligation or protected verification remains; historical exemption denied."};
  }
  const proven=evidence.activity==="INACTIVE"&&evidence.obligations==="CLEAR"&&evidence.missingEvidence==="HISTORICAL_ONLY"&&evidence.standardProtection==="NOT_CURRENT"&&["activity","obligations","missingEvidence","standardProtection"].every(k=>Boolean(evidence.provenance[k as keyof typeof evidence.provenance]?.trim()));
  if(!proven)return{sourceRef,treatment:"NEEDS_HUMAN_REVIEW" as const,reason:"Current obligations have not been affirmatively ruled out by canonical evidence; historical exemption denied."};
  return{sourceRef,treatment:"HISTORICAL_UNVERIFIED" as const,code:"LEGACY_VERIFICATION_DEBT" as const,reason:"Missing verification is historical only. Source/history remain unchanged; no VERIFIED outcome is asserted.",provenance:{...evidence.provenance}};
}
