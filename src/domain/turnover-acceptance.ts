import {humanAttributionOf,type HumanAttributed} from '@/domain/human-attribution';
export const TURNOVER_VERIFIED_READY_STANDARD="TURNOVER_VERIFIED_READY_V1" as const;

export const TURNOVER_ACCEPTANCE_CRITERIA=[
 {id:"CORRECT_BED",label:"Correct physical bed verified"},
 {id:"FRESH_FITTED_LINEN",label:"Fresh fitted linen"},
 {id:"BED_PROPERLY_MADE",label:"Bed properly made"},
 {id:"NO_GUEST_BELONGINGS",label:"No guest belongings remain"},
 {id:"CLEAN_FLOOR_SURFACES",label:"Floor and surfaces clean"},
 {id:"BINS_EMPTIED",label:"Bins emptied"},
 {id:"NO_ODOR",label:"No unacceptable odor"},
 {id:"AMENITIES_RESTOCKED",label:"Required amenities and restock complete"},
 {id:"BATHROOM_CLEAN_SUPPLIES",label:"Bathroom clean and supplies replenished"},
 {id:"NO_OCCUPANCY_AFFECTING_DEFECTS",label:"No occupancy-affecting defects"},
 {id:"PRESENTATION_INTENTIONAL",label:"Presentation is intentional and guest-ready"},
 {id:"PHYSICAL_CHECK_COMPLETE",label:"Permitted verifier physically checked the bed"},
] as const;

export type TurnoverAcceptanceCriterionId=(typeof TURNOVER_ACCEPTANCE_CRITERIA)[number]["id"];
export type TurnoverAcceptanceRecord=HumanAttributed&{standard:typeof TURNOVER_VERIFIED_READY_STANDARD;criteria:TurnoverAcceptanceCriterionId[];verifiedAt:string;verifiedBy:string;};

const allowed=new Set<string>(TURNOVER_ACCEPTANCE_CRITERIA.map(item=>item.id));
const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;

export function normalizeTurnoverAcceptanceCriteria(value:unknown):TurnoverAcceptanceCriterionId[]{
 if(!Array.isArray(value))return[];
 const out:TurnoverAcceptanceCriterionId[]=[];const seen=new Set<string>();
 for(const candidate of value){if(typeof candidate!=="string"||!allowed.has(candidate)||seen.has(candidate))continue;seen.add(candidate);out.push(candidate as TurnoverAcceptanceCriterionId);}
 return out;
}

export function missingTurnoverAcceptanceCriteria(value:unknown){
 const present=new Set(normalizeTurnoverAcceptanceCriteria(value));
 return TURNOVER_ACCEPTANCE_CRITERIA.filter(item=>!present.has(item.id));
}

export function requireCompleteTurnoverAcceptance(value:unknown):TurnoverAcceptanceCriterionId[]{
 const criteria=normalizeTurnoverAcceptanceCriteria(value);const missing=missingTurnoverAcceptanceCriteria(criteria);
 if(missing.length)throw new Error(`VERIFIED READY requires the complete physical acceptance checklist. Missing: ${missing.map(item=>item.label).join("; ")}.`);
 return criteria;
}

export function turnoverAcceptanceRecord(value:unknown):TurnoverAcceptanceRecord|null{
 const row=record(value);if(!row||row.standard!==TURNOVER_VERIFIED_READY_STANDARD)return null;
 const verifiedAt=text(row.verifiedAt),verifiedBy=text(row.verifiedBy);if(!verifiedAt||!verifiedBy)return null;
 const criteria=normalizeTurnoverAcceptanceCriteria(row.criteria);if(missingTurnoverAcceptanceCriteria(criteria).length)return null;
 return{...humanAttributionOf(row),standard:TURNOVER_VERIFIED_READY_STANDARD,criteria,verifiedAt,verifiedBy};
}

export function createTurnoverAcceptanceRecord(criteria:unknown,verifiedBy:string,verifiedAt:string):TurnoverAcceptanceRecord{
 const actor=verifiedBy.trim();if(!actor)throw new Error("A verifier identity is required.");
 return{standard:TURNOVER_VERIFIED_READY_STANDARD,criteria:requireCompleteTurnoverAcceptance(criteria),verifiedAt,verifiedBy:actor};
}
