export const atlasD2States=[
  "START","CONTEXT_INSPECTION","GOVERNED_PHYSICS_RESOLUTION","CANONICAL_EVIDENCE_RESOLUTION","REASONING_READY","STRUCTURED_REASONING","VALIDATION","OPTIONAL_SINGLE_REPAIR","VALIDATED_ANALYSIS","NORMALIZE_CANDIDATE","DRY_VALIDATE_D1_CONTRACT","ANALYSIS_ACTIVE","SAVE_READY","FROZEN_PACKAGE_ACTIVE","EXPLICIT_SAVE_INTENT","PACKAGE_REVALIDATION","BOUNDED_PERSISTENCE","CANDIDATE_CREATED","PACKAGE_CONSUMED",
  "CONTEXT_REJECTED","RETRIEVAL_FAILED","VALIDATION_FAILED","REPAIR_FAILED","PACKAGE_INVALID","PERSISTENCE_REJECTED","CONSUMED",
] as const;

export type AtlasD2State=typeof atlasD2States[number];

// Turn routing does not replace the persisted frozen-package lifecycle.
export type AtlasD2PackageTurnMode="DISCUSSION"|"SAVE"|"ABANDON"|"NEW_ANALYSIS"|"OTHER";

// Recognize only questions about saving the existing package, not new analysis
// commands or unrelated uses of "save". Lifecycle/explicit-intent routing wins.
export function isAtlasSaveReadyDiscussion(message:string):boolean{
  const request=message.replace(/[‘’]/g,"'").replace(/\s+/g," ").trim();
  const target="(?:this|it|this (?:analysis|package|candidate))";
  const candidate="(?: as a learning candidate)?(?: for review)?";
  return new RegExp(`^(?:please\\s+)?(?:`+
    `(?:should|could|can) (?:we|I) save ${target}${candidate}|`+
    `(?:can|could) ${target} be saved${candidate}|`+
    `is ${target} ready to (?:be saved|save)${candidate}|`+
    `what happens if (?:we|I) save ${target}${candidate}|`+
    `what would saving ${target}${candidate} mean`+
    `)[?.!]*$`,"i").test(request);
}

export function routeAtlasD2PackageTurn(input:{message:string;hasActivePackage:boolean;current:boolean;explicitSave:boolean;explicitAbandon:boolean;explicitPrivateMemory:boolean}):AtlasD2PackageTurnMode{
  if(!input.current)return "OTHER";
  if(input.explicitAbandon&&input.hasActivePackage)return "ABANDON";
  if(input.explicitSave)return "SAVE";
  if(!input.hasActivePackage||input.explicitPrivateMemory)return "OTHER";
  const request=input.message.replace(/[‘’]/g,"'").replace(/\s+/g," ").trim();
  const physicsSubject=/\b(?:house physics|governed physics|physics proposition|physics evidence|physics applicability|learning candidate|repeated pattern)\b/i.test(request);
  const analysisCommand=/(?:^|[.!?]\s+)(?:please\s+)?(?:analy[sz]e|reanaly[sz]e|re-analy[sz]e|evaluate|assess|investigate|review)\b/i.test(request)
    ||/^(?:please\s+)?(?:start|run|begin)\s+(?:(?:a|another|new|fresh|governed|physics)\s+)*analysis\b/i.test(request);
  return physicsSubject&&analysisCommand?"NEW_ANALYSIS":"DISCUSSION";
}

const terminal=new Set<AtlasD2State>(["CONTEXT_REJECTED","RETRIEVAL_FAILED","VALIDATION_FAILED","REPAIR_FAILED","PACKAGE_INVALID","PERSISTENCE_REJECTED","CONSUMED"]);

export const atlasD2Transitions:Readonly<Record<AtlasD2State,readonly AtlasD2State[]>>={
  START:["CONTEXT_INSPECTION","GOVERNED_PHYSICS_RESOLUTION","EXPLICIT_SAVE_INTENT"],
  CONTEXT_INSPECTION:["GOVERNED_PHYSICS_RESOLUTION","CONTEXT_REJECTED"],
  GOVERNED_PHYSICS_RESOLUTION:["CANONICAL_EVIDENCE_RESOLUTION","RETRIEVAL_FAILED"],
  CANONICAL_EVIDENCE_RESOLUTION:["REASONING_READY","RETRIEVAL_FAILED"],
  REASONING_READY:["STRUCTURED_REASONING"],
  STRUCTURED_REASONING:["VALIDATION","VALIDATION_FAILED"],
  VALIDATION:["OPTIONAL_SINGLE_REPAIR","VALIDATED_ANALYSIS","VALIDATION_FAILED"],
  OPTIONAL_SINGLE_REPAIR:["VALIDATED_ANALYSIS","REPAIR_FAILED"],
  VALIDATED_ANALYSIS:["NORMALIZE_CANDIDATE"],
  NORMALIZE_CANDIDATE:["DRY_VALIDATE_D1_CONTRACT","ANALYSIS_ACTIVE","VALIDATION_FAILED"],
  DRY_VALIDATE_D1_CONTRACT:["SAVE_READY","ANALYSIS_ACTIVE","VALIDATION_FAILED"],
  ANALYSIS_ACTIVE:["CONSUMED"],
  SAVE_READY:["EXPLICIT_SAVE_INTENT","CONSUMED"],
  FROZEN_PACKAGE_ACTIVE:["EXPLICIT_SAVE_INTENT","CONSUMED"],
  EXPLICIT_SAVE_INTENT:["PACKAGE_REVALIDATION","PACKAGE_INVALID"],
  PACKAGE_REVALIDATION:["BOUNDED_PERSISTENCE","PACKAGE_INVALID"],
  BOUNDED_PERSISTENCE:["CANDIDATE_CREATED","PERSISTENCE_REJECTED"],
  CANDIDATE_CREATED:["PACKAGE_CONSUMED"],
  PACKAGE_CONSUMED:["CONSUMED"],
  CONTEXT_REJECTED:[],RETRIEVAL_FAILED:[],VALIDATION_FAILED:[],REPAIR_FAILED:[],PACKAGE_INVALID:[],PERSISTENCE_REJECTED:[],CONSUMED:[],
};

export function transitionAtlasD2State(current:AtlasD2State,next:AtlasD2State):AtlasD2State{
  if(terminal.has(current)||!atlasD2Transitions[current].includes(next))throw new Error(`Illegal Atlas D2 state transition ${current} -> ${next}.`);
  return next;
}

export function atlasD2StateIsTerminal(state:AtlasD2State){return terminal.has(state)}
