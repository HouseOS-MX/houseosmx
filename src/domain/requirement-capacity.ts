export type CapacityStatus="INPUTS_INCOMPLETE"|"WITHIN_CAPACITY"|"CAPACITY_RISK"|"CAPACITY_FAILURE";

export type CapacityRequirementInput={
  requirementId:string;
  requiredMinutes:number|null;
  qualificationConfirmed:boolean|null;
};

export type CapacityAssessmentInput={
  requirements:CapacityRequirementInput[];
  availableQualifiedMinutes:number|null;
  confirmedImpossible?:boolean;
  evidence?:string[];
};

export type CapacityAssessment={
  status:CapacityStatus;
  requiredMinutes:number|null;
  availableQualifiedMinutes:number|null;
  marginMinutes:number|null;
  missingInputs:string[];
  evidence:string[];
  reason:string;
};

/**
 * Decision 56: House OS may identify capacity risk only from explicit workload
 * and qualified-capacity evidence. Missing task-duration or staffing inputs are
 * a policy/data gap, never permission to invent estimates and blame execution.
 */
export function assessRequirementCapacity(input:CapacityAssessmentInput):CapacityAssessment{
  const evidence=(input.evidence||[]).filter(Boolean);
  if(!input.requirements.length)return{status:"WITHIN_CAPACITY",requiredMinutes:0,availableQualifiedMinutes:input.availableQualifiedMinutes,marginMinutes:input.availableQualifiedMinutes,missingInputs:[],evidence,reason:"No Requirement workload is present in the evaluated window."};

  const missingInputs:string[]=[];
  if(input.availableQualifiedMinutes===null||!Number.isFinite(input.availableQualifiedMinutes)||input.availableQualifiedMinutes<0)missingInputs.push("AVAILABLE_QUALIFIED_MINUTES");
  const missingEffort=input.requirements.filter(row=>row.requiredMinutes===null||!Number.isFinite(row.requiredMinutes)||row.requiredMinutes<0).map(row=>row.requirementId);
  if(missingEffort.length)missingInputs.push(`REQUIRED_MINUTES:${missingEffort.join(",")}`);
  const unknownQualification=input.requirements.filter(row=>row.qualificationConfirmed===null).map(row=>row.requirementId);
  if(unknownQualification.length)missingInputs.push(`QUALIFICATION:${unknownQualification.join(",")}`);
  const unqualified=input.requirements.filter(row=>row.qualificationConfirmed===false).map(row=>row.requirementId);
  if(unqualified.length)missingInputs.push(`QUALIFIED_OWNER:${unqualified.join(",")}`);
  if(missingInputs.length)return{status:"INPUTS_INCOMPLETE",requiredMinutes:null,availableQualifiedMinutes:input.availableQualifiedMinutes,marginMinutes:null,missingInputs,evidence,reason:"Capacity cannot be judged from incomplete workload or qualified-staff evidence. House OS will not invent effort estimates."};

  const requiredMinutes=input.requirements.reduce((sum,row)=>sum+(row.requiredMinutes||0),0);
  const availableQualifiedMinutes=input.availableQualifiedMinutes as number;
  const marginMinutes=availableQualifiedMinutes-requiredMinutes;
  if(input.confirmedImpossible)return{status:"CAPACITY_FAILURE",requiredMinutes,availableQualifiedMinutes,marginMinutes,missingInputs:[],evidence,reason:"Evidence confirms the required workload cannot be achieved in the available qualified capacity window. A priority or alternative-plan decision is required."};
  if(requiredMinutes>availableQualifiedMinutes)return{status:"CAPACITY_RISK",requiredMinutes,availableQualifiedMinutes,marginMinutes,missingInputs:[],evidence,reason:"Required work exceeds the recorded qualified capacity. Management should prioritize, redistribute, add support, or safely defer eligible work."};
  return{status:"WITHIN_CAPACITY",requiredMinutes,availableQualifiedMinutes,marginMinutes,missingInputs:[],evidence,reason:"Recorded qualified capacity covers the recorded Requirement workload in this window."};
}
