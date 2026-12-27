import {humanAttributionOf,type HumanAttributed} from '@/domain/human-attribution';
export const TURNOVER_VERIFIED_READY_STANDARD="TURNOVER_VERIFIED_READY_V1" as const;

export const PRIVATE_ROOM_STANDARD = "PRIVATE_ROOM_VERIFIED_READY_V1" as const;

// History and readiness projections need stable evidence IDs, not the inspection UI.
// Keep these independent of display order. A changed set requires a new standard.
export const DORM_STANDARD="DORM_BED_V1" as const;
export const dormBedIds=["CORRECT_BED",...Array.from({length:27},(_,i)=>`DB${i+2}` as const)] as const;
const privateIds = [
  "BATH_TOILET","BATH_SINK","BATH_MIRROR","BATH_CABINET",
  "BATH_CABINET_EMPTY","BATH_SHOWER_SURFACES","BATH_SHOWER_GLASS","BATH_SHOWER_DRY",
  "BATH_DRAIN","BATH_FLOOR","BATH_BIN","BATH_ODOR",
  "BATH_MOLD","BATH_LEAKS","BATH_LIGHTS","BATH_LOCK",
  "BATH_FIXTURES","BATH_TOWELS","BATH_HAND_TOWEL","BATH_MAT",
  "BATH_PAPER","BATH_HAND_SOAP","BATH_SHOWER_SUPPLIES","ROOM_FITTED_SHEET",
  "ROOM_TOP_SHEET","ROOM_PILLOWCASES","ROOM_PILLOWS","ROOM_DUVET",
  "ROOM_BEDDING","ROOM_MATTRESS","ROOM_HEADBOARD","ROOM_FLOOR",
  "ROOM_UNDER_BED","ROOM_NIGHTSTANDS","ROOM_SURFACES","ROOM_WARDROBE",
  "ROOM_MIRRORS","ROOM_WINDOWS_CLEAN","ROOM_CURTAINS","ROOM_TOUCHPOINTS",
  "ROOM_BIN","ROOM_BELONGINGS","ROOM_ODOR","ROOM_PESTS",
  "ROOM_LIGHTS","ROOM_BEDSIDE_LIGHTS","ROOM_COOLING","ROOM_WINDOWS",
  "ROOM_PRIVACY","ROOM_FURNITURE","ROOM_LOCK","ROOM_LAYOUT",
  "ROOM_AMENITIES","ROOM_EQUIPMENT","ROOM_FINAL"
] as const;
const originalIds = [
  "CORRECT_BED","FRESH_FITTED_LINEN","BED_PROPERLY_MADE","NO_GUEST_BELONGINGS",
  "CLEAN_FLOOR_SURFACES","BINS_EMPTIED","NO_ODOR","AMENITIES_RESTOCKED",
  "BATHROOM_CLEAN_SUPPLIES","NO_OCCUPANCY_AFFECTING_DEFECTS","PRESENTATION_INTENTIONAL","PHYSICAL_CHECK_COMPLETE"
] as const;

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

export type TurnoverStandard = typeof DORM_STANDARD | typeof TURNOVER_VERIFIED_READY_STANDARD | typeof PRIVATE_ROOM_STANDARD;
export type TurnoverAcceptanceCriterionId = (typeof dormBedIds)[number] | (typeof originalIds)[number] | (typeof privateIds)[number];
export type TurnoverAcceptanceCriterion = {id:TurnoverAcceptanceCriterionId;label:string};
export type TurnoverAcceptanceRecord=HumanAttributed&{standard:TurnoverStandard;criteria:TurnoverAcceptanceCriterionId[];verifiedAt:string;verifiedBy:string;};

function idsFor(standard:TurnoverStandard):readonly TurnoverAcceptanceCriterionId[] {
 return standard===DORM_STANDARD?dormBedIds:standard===PRIVATE_ROOM_STANDARD ? privateIds : originalIds;
}

const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;

export function normalizeTurnoverAcceptanceCriteria(value:unknown,standard:TurnoverStandard=TURNOVER_VERIFIED_READY_STANDARD):TurnoverAcceptanceCriterionId[]{
 if(!Array.isArray(value))return[];
 const allowed=new Set<string>(idsFor(standard));
 return [...new Set(value)].filter((id):id is TurnoverAcceptanceCriterionId=>allowed.has(id));
}

export function missingTurnoverAcceptanceCriteria(value:unknown,standard:TurnoverStandard=TURNOVER_VERIFIED_READY_STANDARD){
 const present=new Set(normalizeTurnoverAcceptanceCriteria(value,standard));
 return idsFor(standard).filter(id=>!present.has(id));
}

export function requireCompleteTurnoverAcceptance(value:unknown,standard:TurnoverStandard=TURNOVER_VERIFIED_READY_STANDARD):TurnoverAcceptanceCriterionId[]{
 const criteria=normalizeTurnoverAcceptanceCriteria(value,standard);const missing=missingTurnoverAcceptanceCriteria(criteria,standard);
 if(missing.length)throw new Error(`VERIFIED READY requires the complete physical acceptance checklist. Missing: ${missing.join(", ")}.`);
 return criteria;
}

export function turnoverAcceptanceRecord(value:unknown):TurnoverAcceptanceRecord|null{
 const row=record(value);if(!row)return null;
 const standard=row.standard;
 if(standard!==DORM_STANDARD&&standard!==TURNOVER_VERIFIED_READY_STANDARD&&standard!==PRIVATE_ROOM_STANDARD)return null;
 const verifiedAt=text(row.verifiedAt),verifiedBy=text(row.verifiedBy);if(!verifiedAt||!verifiedBy)return null;
 const criteria=normalizeTurnoverAcceptanceCriteria(row.criteria,standard);if(criteria.length!==idsFor(standard).length)return null;
 return{...humanAttributionOf(row),standard,criteria,verifiedAt,verifiedBy};
}

export function createTurnoverAcceptanceRecord(criteria:unknown,verifiedBy:string,verifiedAt:string,standard:TurnoverStandard=TURNOVER_VERIFIED_READY_STANDARD):TurnoverAcceptanceRecord{
 const actor=verifiedBy.trim();if(!actor)throw new Error("A verifier identity is required.");
 return{standard,criteria:requireCompleteTurnoverAcceptance(criteria,standard),verifiedAt,verifiedBy:actor};
}
