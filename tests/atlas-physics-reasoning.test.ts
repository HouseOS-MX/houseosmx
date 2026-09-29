import {describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {atlasCausalDisclosureContract,buildAtlasReasoningProvenance,compareAtlasReasoningProvenance,deriveAtlasAllowedNumericLiterals,deriveAtlasCausalDisclosureObligation,deriveAtlasClaimSupportEligibility,deriveAtlasRequiredFindings,detectAtlasReplayRequest,extractAtlasMaterialCausalHypothesis,extractAtlasSemanticNumericLiterals,parseReplayCutoff,projectAtlasEvidenceState,projectAtlasPhysicsRegistry,renderAtlasGovernedReasoning,validateAtlasGovernedReasoning,type AtlasBoundedClaim,type AtlasGovernedReasoning,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";
import type {PhysicsEvidenceClassification,PhysicsPropositionVersion,PhysicsRegistryEntry} from "@/domain/house-physics";
import {assertAtlasToolAllowed,buildAtlasAssistantContext,buildAtlasInstructions,selectAtlasTurnMessages} from "@/server/atlas-agent";
import {atlasReplayToolDefinitions,atlasToolDefinitions} from "@/server/atlas-tools";

const version=(number:number,publishedAt:string|null,overrides:Partial<PhysicsPropositionVersion>={}):PhysicsPropositionVersion=>({id:`version-${number}`,propositionId:"prop-1",propositionKey:"PACE-001",propertyId:"property-1",version:number,governanceState:publishedAt?"PUBLISHED":"DRAFT",domain:"BAR",title:"Bar pace",statement:`Version ${number} statement`,intendedState:null,openQuestion:null,conditions:{threshold:20},status:number===1?"TESTING":"SUPPORTED",confidence:number===1?"EMERGING":"SUPPORTED",replacesVersion:number===1?null:number-1,sourceType:"OWNER",sourceRef:null,createdBy:"owner",createdByName:"Owner",createdByRole:"Owner",createdAt:`2026-09-0${number}T10:00:00.000Z`,publishedBy:publishedAt?"owner":null,publishedByName:publishedAt?"Owner":null,publishedAt,retiredReason:null,causalConclusion:false,...overrides});
const evidence=(id:string,classifiedAt:string,relation:PhysicsEvidenceClassification["relation"],supersedesClassificationId:string|null=null,truth:PhysicsEvidenceClassification["sourceTruth"]={kind:"NUMBER",value:20}):PhysicsEvidenceClassification=>({id,propertyId:"property-1",propositionId:"prop-1",propositionVersion:1,evidenceId:"EV-1",relation,sourceType:"OBSERVATION",source:"Phase 2",sourceRef:"OBS-1",sourceTruth:truth,observedAt:"2026-09-01T08:00:00.000Z",scheduledAt:null,actualObservedAt:"2026-09-01T08:00:00.000Z",freshness:"CURRENT",value:20,provenance:{observationId:"OBS-1"},interventionRef:null,rationale:`${relation} rationale`,classifiedBy:"owner",classifiedByName:"Owner",classifiedByRole:"Owner",classifiedAt,supersedesClassificationId,causalConclusion:false});
const entry=(classifications:PhysicsEvidenceClassification[]=[evidence("class-a","2026-09-02T10:00:00.000Z","SUPPORTS"),evidence("class-b","2026-09-04T10:00:00.000Z","CONTRADICTS","class-a")]):PhysicsRegistryEntry=>({propositionId:"prop-1",propositionKey:"PACE-001",current:version(2,"2026-09-05T10:00:00.000Z"),versions:[version(1,"2026-09-01T10:00:00.000Z"),version(2,"2026-09-05T10:00:00.000Z"),version(3,null)],classifications});

describe("Atlas Physics replay cutoff",()=>{
  it.each([
    ["2026-09-01T10:00:00Z","2026-09-01T10:00:00.000Z"],
    ["2026-09-01T10:00:00.123Z","2026-09-01T10:00:00.123Z"],
    ["2026-09-01T04:00:00-06:00","2026-09-01T10:00:00.000Z"],
  ])("accepts an explicit zoned cutoff %s",(input,expected)=>expect(parseReplayCutoff(input)).toBe(expected));

  it.each(["","2026-09-01","2026-09-01T10:00","tomorrow",null,undefined])("rejects invalid cutoff %s",input=>expect(()=>parseReplayCutoff(input)).toThrow("explicit valid ISO 8601"));

  it.each([
    ["What does House Physics say now?","CURRENT",null],
    ["Show the registry","CURRENT",null],
    ["Replay as-of 2026-09-03T12:00:00Z","REPLAY","2026-09-03T12:00:00.000Z"],
    ["What did Atlas know at that time 2026-09-03T06:00:00-06:00?","REPLAY","2026-09-03T12:00:00.000Z"],
  ])("detects turn mode for %s",(message,mode,cutoff)=>expect(detectAtlasReplayRequest(message)).toEqual({mode,cutoff}));

  it.each(["Replay the Physics registry","What did Atlas know at that time? "])("fails closed when replay has no cutoff: %s",message=>expect(()=>detectAtlasReplayRequest(message)).toThrow("explicit valid ISO 8601"));
});

describe("Atlas Physics current and time-T projection",()=>{
  it("selects latest published version for current truth",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"CURRENT",now:"2026-09-06T00:00:00Z"}).propositions[0].selectedVersion.version).toBe(2));
  it("excludes drafts from current truth",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"CURRENT",now:"2026-09-06T00:00:00Z"}).propositions[0].publishedVersions.map(item=>item.version)).toEqual([1,2]));
  it("selects v1 before v2 publication",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"REPLAY",cutoff:"2026-09-03T00:00:00Z"}).propositions[0].selectedVersion.version).toBe(1));
  it("selects v2 at its publication boundary",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"REPLAY",cutoff:"2026-09-05T10:00:00Z"}).propositions[0].selectedVersion.version).toBe(2));
  it("excludes a proposition before first publication",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"REPLAY",cutoff:"2026-08-31T23:59:59Z"}).propositions).toEqual([]));
  it("shows classification A before correction B exists",()=>{const p=projectAtlasPhysicsRegistry([entry()],{mode:"REPLAY",cutoff:"2026-09-03T00:00:00Z"}).propositions[0];expect(p.evidenceHistory.map(item=>[item.classification.id,item.active])).toEqual([["class-a",true]])});
  it("keeps classification A after correction B",()=>{const p=projectAtlasPhysicsRegistry([entry()],{mode:"REPLAY",cutoff:"2026-09-04T10:00:00Z"}).propositions[0];expect(p.evidenceHistory.map(item=>item.classification.id)).toEqual(["class-a","class-b"])});
  it("marks A superseded and B active after correction",()=>{const p=projectAtlasPhysicsRegistry([entry()],{mode:"CURRENT",now:"2026-09-06T00:00:00Z"}).propositions[0];expect(p.evidenceHistory.map(item=>[item.classification.id,item.active])).toEqual([["class-a",false],["class-b",true]])});
  it("never creates a causal conclusion",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"CURRENT",now:"2026-09-06T00:00:00Z"}).causalConclusion).toBe(false));
  it("labels replay scope with the normalized cutoff",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"REPLAY",cutoff:"2026-09-03T06:00:00-06:00"}).claims[0].id).toContain("2026-09-03T12:00:00.000Z"));
  it("filters by governed proposition text",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"CURRENT",now:"2026-09-06T00:00:00Z",query:"bar pace"}).propositions).toHaveLength(1));
  it("returns no false match for a query",()=>expect(projectAtlasPhysicsRegistry([entry()],{mode:"CURRENT",now:"2026-09-06T00:00:00Z",query:"housekeeping"}).propositions).toHaveLength(0));
});

describe("Atlas governed reasoning contract",()=>{
  const bounded:AtlasBoundedClaim[]=[
    {id:"physics:prop-1:v1",kind:"PROPOSITION",data:{statement:"Bar pace threshold is 20",status:"TESTING",causalConclusion:false}},
    {id:"physics-evidence:known",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:20},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,causalConclusion:false}},
  ];
  const ambiguous:AtlasBoundedClaim={id:"physics-evidence:unknown",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,causalConclusion:false}};
  const contested=[...bounded,ambiguous];
  const valid=(overrides:Record<string,unknown>={})=>({summary:"The governed record is bounded.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:["physics:prop-1:v1"]}],limitations:[],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false,...overrides});
  it("accepts a fully bounded governed answer",()=>expect(validateAtlasGovernedReasoning(valid(),bounded).claims).toHaveLength(1));
  it("rejects an unknown canonical claim ID",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:["physics-evidence:invented"]}]}),bounded)).toThrow("unknown claim ID"));
  it("rejects a material claim without support",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:[]}]}),bounded)).toThrow("no bounded support"));
  it("rejects duplicate canonical support IDs in an ordinary claim",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:["physics:prop-1:v1","physics:prop-1:v1"]}]}),bounded)).toThrow("duplicate support claim IDs"));
  it("rejects an unsupported number",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The result is 999.",supportingClaimIds:["physics-evidence:known"]}]}),bounded)).toThrow("unsupported numeric literal"));
  it("validates numbers in every material summary and limitation field",()=>{
    const supported=valid({summary:"The governed threshold is 20.",limitations:["The threshold of 20 remains bounded."]});
    expect(validateAtlasGovernedReasoning(supported,bounded).summary).toContain("20");
    expect(()=>validateAtlasGovernedReasoning(valid({summary:"The governed threshold is 999."}),bounded)).toThrow("summary contains an unsupported numeric literal 999");
    expect(()=>validateAtlasGovernedReasoning(valid({limitations:["An unrelated cohort measured 999."]}),bounded)).toThrow("limitation 1 contains an unsupported numeric literal 999");
  });
  it.each([
    [{value:140},"The result is 14."],
    [{value:18},"The result is 8."],
    [{value:12.5},"The result is 12.6."],
    [{value:"68.97%"},"The result is 69%."],
  ])("rejects exact-normalization collisions instead of substring matches",(sourceTruth,statement)=>{
    const claim:AtlasBoundedClaim={id:"physics-evidence:exact",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",...sourceTruth},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}};
    expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement,supportingClaimIds:[claim.id]}]}),[...bounded,claim])).toThrow("unsupported numeric literal");
  });
  it.each([
    [{kind:"NUMBER",value:12.5},"The result is 12.5."],
    [{kind:"TEXT",value:"68.97%"},"The governed rate is 68.97%."],
    [{kind:"TEXT",value:"MX$9,930"},"The governed sales value is MX$9,930."],
    [{kind:"NUMBER",value:0},"The governed count is 0."],
  ])("accepts exact decimal, percentage, currency, and zero literals",(sourceTruth,statement)=>{
    const claim:AtlasBoundedClaim={id:"physics-evidence:normalized",kind:"EVIDENCE",data:{sourceTruth,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}};
    expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement,supportingClaimIds:[claim.id]}]}),[...bounded,claim]).claims[0].kind).toBe("FACT");
  });
  it("ignores structural dates, timestamps, UUIDs, versions, and alphanumeric identifiers",()=>{
    expect(extractAtlasSemanticNumericLiterals("As of 2026-09-29T10:15:30.000Z, ID d2000000-0000-4000-8000-000000000023 and v2 remain structural.")).toEqual([]);
    expect(deriveAtlasAllowedNumericLiterals([{id:"d2000000-0000-4000-8000-000000000023",observedAt:"2026-09-29T10:15:30.000Z",version:2,value:8}])).toEqual(["8"]);
  });
  it("accepts ACTIVE concrete evidence as a current fact",()=>expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The result is 20.",supportingClaimIds:["physics-evidence:known"]}]}),bounded).claims[0].kind).toBe("FACT"));
  it("rejects UNKNOWN converted to fact",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The guest nationality is Mexico.",supportingClaimIds:["physics-evidence:unknown"]}]}),contested)).toThrow("unknown evidence"));
  it("rejects ACTIVE UNKNOWN even when its relation is SUPPORTS",()=>{const activeUnknown:AtlasBoundedClaim={id:"physics-evidence:active-unknown",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false}};expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The current pace is established.",supportingClaimIds:[activeUnknown.id]}]}),[...bounded,activeUnknown])).toThrow("unknown evidence")});
  it("accepts ACTIVE UNKNOWN only as uncertainty",()=>{const activeUnknown:AtlasBoundedClaim={id:"physics-evidence:active-unknown",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false}};expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"UNCERTAINTY",epistemicStatus:"UNKNOWN",statement:"The current pace is unknown.",supportingClaimIds:[activeUnknown.id]}]}),[...bounded,activeUnknown]).claims[0].kind).toBe("UNCERTAINTY")});
  it("allows UNKNOWN stated as unknown",()=>expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"UNCERTAINTY",epistemicStatus:"UNKNOWN",statement:"The value is ambiguous and unknown.",supportingClaimIds:["physics-evidence:unknown"]}]}),contested).claims[0].kind).toBe("UNCERTAINTY"));
  it("rejects a hidden ambiguous relationship",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The evidence establishes the answer.",supportingClaimIds:["physics-evidence:unknown"]}]}),contested)).toThrow());
  it("allows ambiguity when made explicit",()=>expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The evidence is ambiguous.",supportingClaimIds:["physics-evidence:unknown"]}]}),contested).claims).toHaveLength(1));
  it("rejects unsupported causality",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement:"The intervention caused the result.",supportingClaimIds:["physics-evidence:known"]}]}),bounded)).toThrow("unsupported causality"));
  it("rejects unsupported causality in summary prose",()=>expect(()=>validateAtlasGovernedReasoning(valid({summary:"The result changed because of staff performance."}),bounded)).toThrow("summary asserts unsupported causality"));
  it("allows unsupported causality to be stated as not established",()=>expect(validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",claims:[{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Staff performance caused the result is not established.",supportingClaimIds:["physics-evidence:known"]}]}),bounded).claims[0].kind).toBe("UNCERTAINTY"));
  it("rejects NOT_ESTABLISHED without an explicit causal uncertainty claim",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED"}),bounded)).toThrow("explicit causal uncertainty"));
  it("derives one machine-readable causal disclosure obligation from the shared canonical basis",()=>{
    const request='Evaluate the claim: "Staff performance caused the result."';
    expect(extractAtlasMaterialCausalHypothesis(request)).toBe("Staff performance caused the result.");
    expect(deriveAtlasCausalDisclosureObligation(request,bounded)).toEqual({...atlasCausalDisclosureContract,causality:"NOT_ESTABLISHED",materialCausalHypothesis:"Staff performance caused the result.",canonicalSupportClaimIds:["physics-evidence:known","physics:prop-1:v1"]});
  });
  it("does not invent a causal obligation when no material causal hypothesis is requested",()=>expect(deriveAtlasCausalDisclosureObligation("Summarize the governed threshold.",bounded)).toBeNull());
  describe("deterministic required findings",()=>{
    const request='Evaluate the claim: "Staff performance caused the result."';
    const governed:AtlasBoundedClaim[]=[...bounded,
      {id:"physics-evidence:contradict",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:27},relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
      {id:"physics-evidence:ambiguous",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false}},
    ];
    const contracts=deriveAtlasRequiredFindings(request,governed);
    const output=(finding:AtlasRequiredFinding)=>({obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement:finding.obligationType==="CONTRADICTION_DISCLOSURE"?"The governed counterexample contradicts and weakens the pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"The governed observation is ambiguous and remains uncertain.":"Whether staff performance caused the result is not established.",epistemicStatus:finding.requiredEpistemicStatus,supportIds:[finding.obligationType==="CAUSAL_UNCERTAINTY"?"physics:prop-1:v1":finding.eligibleSupportIds[0]]});
    const complete=()=>valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.map(output)});
    it("derives stable contradiction, ambiguity and causal slots before reasoning",()=>{
      expect(contracts.map(item=>item.obligationType)).toEqual(["AMBIGUITY_DISCLOSURE","CAUSAL_UNCERTAINTY","CONTRADICTION_DISCLOSURE"]);
      expect(deriveAtlasRequiredFindings(request,governed)).toEqual(contracts);
      expect(contracts.every(item=>item.obligationId&&item.target&&item.allowedClaimKinds.length&&item.requiredEpistemicStatus==="NOT_ESTABLISHED"&&item.eligibleSupportIds.length&&item.materiality==="MATERIAL")).toBe(true);
    });
    it("accepts the exact complete finding set",()=>expect(validateAtlasGovernedReasoning(complete(),governed,contracts).requiredFindings).toHaveLength(3));
    it("accepts normal, ambiguity, and causal outputs when dedicated findings disclose every governed conflict",()=>{
      const proposition="physics:provider-pattern:v1",support="physics-evidence:provider-support",contradiction="physics-evidence:provider-contradiction",ambiguity="physics-evidence:provider-ambiguity";
      const providerClaims:AtlasBoundedClaim[]=[
        {id:proposition,kind:"PROPOSITION",data:{id:"provider-version",propositionId:"provider-pattern",statement:"Comparable nights warrant bounded review.",causalConclusion:false}},
        {id:support,kind:"EVIDENCE",data:{id:"provider-support",propositionId:"provider-pattern",sourceTruth:{kind:"NUMBER",value:12},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:contradiction,kind:"EVIDENCE",data:{id:"provider-contradiction",propositionId:"provider-pattern",sourceTruth:{kind:"NUMBER",value:8},relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:ambiguity,kind:"EVIDENCE",data:{id:"provider-ambiguity",propositionId:"provider-pattern",sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false}},
      ];
      const providerContracts=deriveAtlasRequiredFindings(request,providerClaims);
      const providerOutput=(finding:AtlasRequiredFinding)=>({obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement:finding.obligationType==="CONTRADICTION_DISCLOSURE"?"The governed counterexample of 8 contradicts the possible pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"The corrected observation is ambiguous and remains unknown.":"Whether staff performance caused the result is not established.",epistemicStatus:finding.requiredEpistemicStatus,supportIds:[finding.obligationType==="CAUSAL_UNCERTAINTY"?proposition:finding.eligibleSupportIds[0]]});
      const common={summary:"The governed record remains bounded.",requiredFindings:providerContracts.map(providerOutput),limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
      const normal={...common,claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The governed observation is 8.",supportingClaimIds:[contradiction]},{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants review.",supportingClaimIds:[proposition]}]};
      const ambiguousCase={...common,claims:[...normal.claims,{kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The corrected observation remains unknown.",supportingClaimIds:[ambiguity]}]};
      const causalCase={...common,claims:[...normal.claims,{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[proposition,support]}]};
      expect(validateAtlasGovernedReasoning(normal,providerClaims,providerContracts).claims).toHaveLength(2);
      expect(validateAtlasGovernedReasoning(ambiguousCase,providerClaims,providerContracts).claims).toHaveLength(3);
      expect(validateAtlasGovernedReasoning(causalCase,providerClaims,providerContracts).claims).toHaveLength(3);
    });
    it("reaches the intended repair defect after conflict disclosure is structurally complete",()=>{
      const completeFindings=contracts.map(output),withoutCausal=completeFindings.filter((_,index)=>contracts[index].obligationType!=="CAUSAL_UNCERTAINTY");
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:withoutCausal}),governed,contracts)).toThrow("missing required obligation CAUSAL_UNCERTAINTY");
    });
    it("still rejects a broad unqualified conclusion and accepts the same conclusion when bounded",()=>{
      const proposition="physics:broad-pattern:v1",support="physics-evidence:broad-support",contradiction="physics-evidence:broad-contradiction";
      const graph:AtlasBoundedClaim[]=[
        {id:proposition,kind:"PROPOSITION",data:{id:"broad-version",propositionId:"broad-pattern",statement:"Comparable nights warrant review.",causalConclusion:false}},
        {id:support,kind:"EVIDENCE",data:{id:"broad-support",propositionId:"broad-pattern",sourceTruth:{kind:"NUMBER",value:12},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:contradiction,kind:"EVIDENCE",data:{id:"broad-contradiction",propositionId:"broad-pattern",sourceTruth:{kind:"NUMBER",value:8},relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
      ];
      const graphContracts=deriveAtlasRequiredFindings("Assess the governed pattern.",graph),graphFindings=graphContracts.map(finding=>({obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement:"The governed counterexample contradicts and weakens the pattern.",epistemicStatus:finding.requiredEpistemicStatus,supportIds:[finding.eligibleSupportIds[0]]}));
      const answer=(statement:string)=>({summary:"The governed record remains bounded.",claims:[{kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement,supportingClaimIds:[proposition,support]}],requiredFindings:graphFindings,limitations:[],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false});
      expect(()=>validateAtlasGovernedReasoning(answer("Comparable nights increase bar pace."),graph,graphContracts)).toThrow("hides conflicting evidence in a broad conclusion");
      expect(validateAtlasGovernedReasoning(answer("Comparable nights may support a bounded pattern, but it remains contested."),graph,graphContracts).claims).toHaveLength(1);
    });
    it("rejects duplicate canonical support IDs in a required finding",()=>{
      const duplicate=contracts.map((item,index)=>index?output(item):{...output(item),supportIds:[output(item).supportIds[0],output(item).supportIds[0]]});
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:duplicate}),governed,contracts)).toThrow("duplicate support claim IDs");
    });
    it("rejects a missing contradiction slot",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.filter(item=>item.obligationType!=="CONTRADICTION_DISCLOSURE").map(output)}),governed,contracts)).toThrow("missing required obligation CONTRADICTION_DISCLOSURE"));
    it("rejects a missing ambiguity slot",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.filter(item=>item.obligationType!=="AMBIGUITY_DISCLOSURE").map(output)}),governed,contracts)).toThrow("missing required obligation AMBIGUITY_DISCLOSURE"));
    it("rejects NOT_ESTABLISHED enum without the causal slot",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.filter(item=>item.obligationType!=="CAUSAL_UNCERTAINTY").map(output)}),governed,contracts)).toThrow("missing required obligation CAUSAL_UNCERTAINTY"));
    it("rejects an invented obligation",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:[...contracts.map(output),{...output(contracts[0]),obligationId:"invented"}]}),governed,contracts)).toThrow("invents obligation invented"));
    it("rejects a wrong finding kind",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.map((item,index)=>index?output(item):{...output(item),kind:"FACT"})}),governed,contracts)).toThrow("invalid"));
    it("rejects a wrong epistemic status",()=>expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.map((item,index)=>index?output(item):{...output(item),epistemicStatus:"AMBIGUOUS"})}),governed,contracts)).toThrow("invalid"));
    it("rejects noncanonical or outside support",()=>{
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.map((item,index)=>index?output(item):{...output(item),supportIds:["tool:invented"]})}),governed,contracts)).toThrow("non-canonical");
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.map((item,index)=>index?output(item):{...output(item),supportIds:["physics-evidence:known"]})}),governed,contracts)).toThrow("eligible support set");
    });
    it("projects obligation-scoped numeric allowances without cross-obligation copying",()=>{
      const contradiction=contracts.find(item=>item.obligationType==="CONTRADICTION_DISCLOSURE")!;
      const ambiguity=contracts.find(item=>item.obligationType==="AMBIGUITY_DISCLOSURE")!;
      expect(contradiction.allowedNumericLiterals).toEqual(["27"]);
      expect(ambiguity.allowedNumericLiterals).toEqual([]);
      expect(contradiction.explicitDerivedNumericFacts).toEqual([]);
    });
    it("accepts a supported integer and qualitative contradiction but rejects arbitrary and unrelated integers",()=>{
      const contradiction=contracts.find(item=>item.obligationType==="CONTRADICTION_DISCLOSURE")!;
      const replace=(statement:string)=>contracts.map(item=>item.obligationId===contradiction.obligationId?{...output(item),statement}:output(item));
      expect(validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:replace("The governed counterexample of 27 contradicts the pattern.")}),governed,contracts).requiredFindings).toHaveLength(3);
      expect(validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:replace("The governed counterexample contradicts and weakens the pattern.")}),governed,contracts).requiredFindings).toHaveLength(3);
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:replace("The governed counterexample of 20 contradicts the pattern.")}),governed,contracts)).toThrow(/unsupported numeric literal 20.*Allowed numeric literals: 27.*Eligible support IDs: physics-evidence:contradict/);
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:replace("The governed counterexample count is 3.")}),governed,contracts)).toThrow("unsupported numeric literal 3");
    });
    it("reproduces the hosted 8-versus-unrelated-14 failure exactly",()=>{
      const hosted:AtlasBoundedClaim[]=[...bounded,
        {id:"physics-evidence:d2000000-0000-4000-8000-000000000022",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:14},value:{pace:14},label:"D2-FINAL-SUPPORT-14",relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:"physics-evidence:d2000000-0000-4000-8000-000000000023",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:8},relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
      ];
      const hostedContracts=deriveAtlasRequiredFindings(request,hosted),contradiction=hostedContracts.find(item=>item.obligationType==="CONTRADICTION_DISCLOSURE")!;
      const findings=(statement:string)=>hostedContracts.map(item=>item.obligationId===contradiction.obligationId?{...output(item),statement}:output(item));
      expect(contradiction.allowedNumericLiterals).toEqual(["8"]);
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:findings("The contradiction measured 14.")}),hosted,hostedContracts)).toThrow("unsupported numeric literal 14");
      expect(validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:findings("The counterexample measured 8 and contradicts the pattern.")}),hosted,hostedContracts).requiredFindings).toHaveLength(hostedContracts.length);
    });
    it("keeps the exact hosted superseded ambiguity visible but ineligible for causal support",()=>{
      const proposition="physics:d2000000-0000-4000-8000-000000000012:v1",support1="physics-evidence:d2000000-0000-4000-8000-000000000021",support2="physics-evidence:d2000000-0000-4000-8000-000000000022",contradiction="physics-evidence:d2000000-0000-4000-8000-000000000023",historical="physics-evidence:d2000000-0000-4000-8000-000000000024",correctedUnknown="physics-evidence:d2000000-0000-4000-8000-000000000025";
      const hosted:AtlasBoundedClaim[]=[
        {id:proposition,kind:"PROPOSITION",data:{statement:"Comparable verified low-pace nights warrant bounded review.",causalConclusion:false}},
        {id:support1,kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:12},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:support2,kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:14},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:contradiction,kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:8},relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
        {id:historical,kind:"EVIDENCE",data:{sourceTruth:{kind:"TEXT",value:"initially treated as comparable"},relation:"AMBIGUOUS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false}},
        {id:correctedUnknown,kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,supersedesClassificationId:"d2000000-0000-4000-8000-000000000024"}},
      ];
      const hostedContracts=deriveAtlasRequiredFindings(request,hosted),causal=hostedContracts.find(item=>item.obligationType==="CAUSAL_UNCERTAINTY")!;
      expect(causal.contextualVisibleIds).toEqual([historical,support1,support2,contradiction,correctedUnknown,proposition].sort());
      expect(causal.eligibleSupportIds).toEqual([support1,support2,contradiction,correctedUnknown,proposition].sort());
      expect(causal.eligibleSupportIds).not.toContain(historical);
      expect(causal.eligibleSupportIds).toContain(correctedUnknown);
      expect(causal.allowedNumericLiterals).toEqual(["12","14","8"]);

      const findingOutput=(finding:AtlasRequiredFinding)=>({obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement:finding.obligationType==="CONTRADICTION_DISCLOSURE"?"The governed counterexample of 8 contradicts the possible pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"The corrected observation is ambiguous and remains unknown.":"Whether staff performance caused the result is not established.",epistemicStatus:finding.requiredEpistemicStatus,supportIds:[finding.obligationType==="CAUSAL_UNCERTAINTY"?correctedUnknown:finding.eligibleSupportIds[0]]});
      const response={summary:"The governed record remains bounded.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review.",supportingClaimIds:[proposition]}],requiredFindings:hostedContracts.map(findingOutput),limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
      expect(validateAtlasGovernedReasoning(response,hosted,hostedContracts).requiredFindings).toHaveLength(hostedContracts.length);
      const forcedHistorical=hostedContracts.map(finding=>finding.obligationId===causal.obligationId?{...findingOutput(finding),supportIds:[historical]}:findingOutput(finding));
      expect(()=>validateAtlasGovernedReasoning({...response,requiredFindings:forcedHistorical},hosted,hostedContracts)).toThrow("outside its eligible support set");
    });
    it("derives numeric allowances from eligible support rather than visible history",()=>{
      const historical:AtlasBoundedClaim={id:"physics-evidence:historical-99",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:99},relation:"AMBIGUOUS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false}};
      const current:AtlasBoundedClaim={id:"physics-evidence:current-unknown",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false}};
      const causal=deriveAtlasRequiredFindings(request,[...bounded,historical,current]).find(item=>item.obligationType==="CAUSAL_UNCERTAINTY")!;
      expect(causal.contextualVisibleIds).toContain(historical.id);
      expect(causal.eligibleSupportIds).not.toContain(historical.id);
      expect(causal.allowedNumericLiterals).not.toContain("99");
    });
    it("fails closed when a required finding has no eligible direct support",()=>{
      const historicalOnly:AtlasBoundedClaim={id:"physics-evidence:historical-only",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:99},relation:"SUPPORTS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false}};
      expect(()=>deriveAtlasRequiredFindings(request,[historicalOnly])).toThrow("REQUIRED_FINDING_NO_ELIGIBLE_SUPPORT");
    });
    it("accepts only explicit server-derived numeric facts with obligation provenance",()=>{
      const contradiction=contracts.find(item=>item.obligationType==="CONTRADICTION_DISCLOSURE")!;
      const derived=deriveAtlasRequiredFindings(request,governed,{[contradiction.obligationId]:[{factId:"observationCount",literal:"3",provenanceSupportIds:contradiction.eligibleSupportIds}]});
      const derivedContract=derived.find(item=>item.obligationId===contradiction.obligationId)!;
      const findings=derived.map(item=>item.obligationId===contradiction.obligationId?{...output(item),statement:"Three is not used; the governed observation count is 3 and the counterexample contradicts the pattern."}:output(item));
      expect(derivedContract.explicitDerivedNumericFacts).toEqual([{factId:"observationCount",literal:"3",provenanceSupportIds:contradiction.eligibleSupportIds}]);
      expect(validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:findings}),governed,derived).requiredFindings).toHaveLength(3);
      expect(()=>validateAtlasGovernedReasoning(valid({causality:"NOT_ESTABLISHED",requiredFindings:contracts.map(item=>item.obligationId===contradiction.obligationId?{...output(item),statement:"The model calculated 3 observations and the counterexample contradicts the pattern."}:output(item))}),governed,contracts)).toThrow("unsupported numeric literal 3");
    });
  });
  it("allows established causality only with governed causal evidence",()=>expect(validateAtlasGovernedReasoning(valid({causality:"ESTABLISHED",claims:[{kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement:"The governed intervention caused the result.",supportingClaimIds:["physics-evidence:causal"]}]}),[...bounded,{id:"physics-evidence:causal",kind:"EVIDENCE",data:{sourceTruth:{kind:"BOOLEAN",value:true},relation:"SUPPORTS",active:true,usableAsCurrentFact:true,causalConclusion:true}}]).causality).toBe("ESTABLISHED"));
  it("rejects provider tool-call IDs as durable material support",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:["tool:call-1"]}]}),[...bounded,{id:"tool:call-1",kind:"TOOL_RESULT",data:{value:"Known"}}])).toThrow("non-canonical"));
  it.each(["tool-log:log-1","request:req-1","thread:thread-1","message:message-1","call_123","classification-raw"])('rejects transient or raw support namespace %s',id=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:[id]}]}),bounded)).toThrow("non-canonical"));
  it("requires every material contradiction and ambiguity to survive into the claim graph",()=>{
    const claims:AtlasBoundedClaim[]=[...bounded,
      {id:"physics-evidence:support-2",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:18},relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
      {id:"physics-evidence:contradict",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:27},relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true}},
      {id:"physics-evidence:ambiguous",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false}},
    ];
    const supportOnly=valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Two observations support the bounded pattern.",supportingClaimIds:["physics-evidence:known","physics-evidence:support-2"]}]});
    expect(()=>validateAtlasGovernedReasoning(supportOnly,claims)).toThrow("CONTRADICTS disclosure");
    const contradictionOnly=valid({claims:[
      {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"One governed observation contradicts and weakens the pattern.",supportingClaimIds:["physics-evidence:contradict"]},
    ]});
    expect(()=>validateAtlasGovernedReasoning(contradictionOnly,claims)).toThrow("AMBIGUOUS disclosure");
    const disclosed=valid({claims:[
      {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Two observations support the bounded pattern.",supportingClaimIds:["physics-evidence:known","physics-evidence:support-2"]},
      {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"One counterexample contradicts and weakens the pattern.",supportingClaimIds:["physics-evidence:contradict"]},
      {kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"Another observation is ambiguous, so the pattern remains uncertain.",supportingClaimIds:["physics-evidence:ambiguous"]},
    ]});
    expect(validateAtlasGovernedReasoning(disclosed,claims).claims).toHaveLength(3);
  });
  it("does not invent disclosure obligations when governed conflict is absent",()=>expect(validateAtlasGovernedReasoning(valid(),bounded).claims).toHaveLength(1));
  it("rejects superseded evidence as a current fact but permits an explicit historical claim",()=>{const claims=[...bounded,{id:"physics-evidence:old",kind:"EVIDENCE" as const,data:{sourceTruth:{kind:"NUMBER",value:20},relation:"SUPPORTS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false}}];expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The current result is 20.",supportingClaimIds:["physics-evidence:old"]}]}),claims)).toThrow("superseded evidence");expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"HISTORICAL",statement:"Previously, the historical result was 20.",supportingClaimIds:["physics-evidence:old"]}]}),claims).claims[0].epistemicStatus).toBe("HISTORICAL")});
  it.each([
    ["UNKNOWN","SUPPORTS"],
    ["NUMBER","AMBIGUOUS"],
  ])("keeps %s/%s numeric evidence outside the current-fact boundary",(truthKind,relation)=>{
    const claim:AtlasBoundedClaim={id:`physics-evidence:${truthKind.toLowerCase()}-${relation.toLowerCase()}`,kind:"EVIDENCE",data:{sourceTruth:{kind:truthKind,value:7},relation,active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false}};
    expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The current result is 7.",supportingClaimIds:[claim.id]}]}),[...bounded,claim])).toThrow(/unknown evidence|not usable as a current fact|support eligibility/);
  });
  it("keeps governed Physics independently expressible when operational evidence is unknown",()=>expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:["physics:prop-1:v1"]}]}),bounded).claims).toHaveLength(1));
  it("rejects GOVERNED_PHYSICS supported only by operational evidence",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:["physics-evidence:known"]}]}),bounded)).toThrow(/without proposition\/version support|support eligibility/));
  it("prevents a Physics proposition from manufacturing a current fact",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The current pace is below the threshold.",supportingClaimIds:["physics:prop-1:v1"]}]}),bounded)).toThrow("support eligibility"));
  it("rejects concrete but unusable evidence as a current fact",()=>{const unusable:AtlasBoundedClaim={id:"physics-evidence:not-applicable",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:20},relation:"NOT_APPLICABLE",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false}};expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The result is 20.",supportingClaimIds:[unusable.id]}]}),[...bounded,unusable])).toThrow("not usable as a current fact")});
  it("rejects claimed action execution",()=>expect(()=>validateAtlasGovernedReasoning(valid({actionExecuted:true}),bounded)).toThrow("read-only"));
  it("rejects claimed operational mutation",()=>expect(()=>validateAtlasGovernedReasoning(valid({operationalMutation:true}),bounded)).toThrow("read-only"));
  it("rejects claimed causal conclusion flag",()=>expect(()=>validateAtlasGovernedReasoning(valid({causalConclusion:true}),bounded)).toThrow("causal"));
  it("renders a natural answer with the no-action boundary",()=>expect(renderAtlasGovernedReasoning(validateAtlasGovernedReasoning(valid(),bounded))).toContain("No action was taken."));
  it("renders limitations when supplied",()=>expect(renderAtlasGovernedReasoning(validateAtlasGovernedReasoning(valid({limitations:["Evidence remains incomplete."]}),bounded))).toContain("Evidence remains incomplete."));
});

describe("Atlas shared epistemic projector and support eligibility",()=>{
  const original=evidence("shared-original","2026-09-02T10:00:00.000Z","SUPPORTS",null,{kind:"NUMBER",value:12});
  const corrected=evidence("shared-corrected","2026-09-04T10:00:00.000Z","AMBIGUOUS","shared-original",{kind:"UNKNOWN"});

  it("derives the accepted cutoff-relative correction semantics once",()=>{
    const projected=projectAtlasEvidenceState([original,corrected],Date.parse("2026-09-05T00:00:00Z"));
    expect(projected.map(item=>({id:item.classification.id,active:item.active,state:item.provenanceState,usable:item.usableAsCurrentFact,obligations:item.obligations,cutoffValid:item.cutoffValid,propertyId:item.propertyId}))).toEqual([
      {id:"shared-original",active:false,state:"SUPERSEDED",usable:false,obligations:["HISTORICAL_ONLY","NOT_CURRENT_FACT"],cutoffValid:true,propertyId:"property-1"},
      {id:"shared-corrected",active:true,state:"CORRECTED",usable:false,obligations:["NOT_CURRENT_FACT","UNCERTAINTY_REQUIRED"],cutoffValid:true,propertyId:"property-1"},
    ]);
  });

  it("restores the original concrete fact at the historical cutoff",()=>{
    const projected=projectAtlasEvidenceState([original,corrected],Date.parse("2026-09-03T00:00:00Z"));
    expect(projected).toHaveLength(1);
    expect(projected[0]).toMatchObject({active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,obligations:["CURRENT_FACT_ALLOWED"]});
  });

  it("maps corrected UNKNOWN to uncertainty-only support and superseded evidence to historical-only support",()=>{
    const projection=projectAtlasPhysicsRegistry([{...entry([original,corrected]),current:version(1,"2026-09-01T10:00:00.000Z"),versions:[version(1,"2026-09-01T10:00:00.000Z")]}],{mode:"CURRENT",now:"2026-09-05T00:00:00Z"});
    const eligibility=deriveAtlasClaimSupportEligibility(projection.claims);
    expect(eligibility.find(item=>item.claimId==="physics-evidence:shared-corrected")).toMatchObject({active:true,provenanceState:"CORRECTED",sourceTruthKind:"UNKNOWN",usableAsCurrentFact:false,obligations:["NOT_CURRENT_FACT","UNCERTAINTY_REQUIRED"],allowedUses:[{kind:"UNCERTAINTY"},{kind:"MISSING_INFORMATION"}]});
    expect(eligibility.find(item=>item.claimId==="physics-evidence:shared-original")).toMatchObject({active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false,obligations:["HISTORICAL_ONLY","NOT_CURRENT_FACT"]});
    expect(eligibility.find(item=>item.claimId==="physics:prop-1:v1")?.allowedUses.some(use=>use.kind==="FACT")).toBe(false);
  });
});

describe("Atlas durable provenance and material replay",()=>{
  const c2Version=version(1,"2026-09-01T10:00:00.000Z",{id:"version-c2-1",propositionId:"prop-c2",propositionKey:"C2-REPLAY-001",title:"Bounded bar pace",statement:"When verified bar pace is below 20, the result is below the governed threshold.",conditions:{threshold:20}});
  const c2Draft=version(2,null,{id:"version-c2-draft",propositionId:"prop-c2",propositionKey:"C2-REPLAY-001",title:"Draft future interpretation",statement:"Draft material must never enter replay.",conditions:{threshold:10}});
  const c2Evidence=(id:string,classifiedAt:string,relation:PhysicsEvidenceClassification["relation"],supersedesClassificationId:string|null=null,sourceTruth:PhysicsEvidenceClassification["sourceTruth"]={kind:"NUMBER",value:12}):PhysicsEvidenceClassification=>({...evidence(id,classifiedAt,relation,supersedesClassificationId,sourceTruth),propositionId:"prop-c2",evidenceId:"EV-C2",sourceRef:`OBS-${id}`,provenance:{observationId:`OBS-${id}`},value:sourceTruth.kind==="NUMBER"?sourceTruth.value:null});
  const c2Entry:PhysicsRegistryEntry={propositionId:"prop-c2",propositionKey:"C2-REPLAY-001",current:c2Version,versions:[c2Version,c2Draft],classifications:[c2Evidence("class-original","2026-09-02T10:00:00.000Z","SUPPORTS"),c2Evidence("class-correction","2026-09-04T10:00:00.000Z","AMBIGUOUS","class-original",{kind:"UNKNOWN"})]};
  const reasoning=(projection:ReturnType<typeof projectAtlasPhysicsRegistry>,corrected=false):AtlasGovernedReasoning=>validateAtlasGovernedReasoning({
    summary:corrected?"The governed evidence is now contested.":"The verified result is below the governed threshold.",
    claims:corrected?[
      {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:["physics:prop-c2:v1"]},
      {kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The operational evidence is ambiguous and the current value is unknown.",supportingClaimIds:["physics-evidence:class-correction"]},
      {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Staff performance caused the result is not established.",supportingClaimIds:["physics:prop-c2:v1","physics-evidence:class-correction"]},
    ]:[
      {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The verified result is 12.",supportingClaimIds:["physics-evidence:class-original"]},
      {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:["physics:prop-c2:v1"]},
      {kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement:"The verified result is below the governed threshold.",supportingClaimIds:["physics:prop-c2:v1","physics-evidence:class-original"]},
      {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Staff performance caused the result is not established.",supportingClaimIds:["physics:prop-c2:v1","physics-evidence:class-original"]},
    ],
    limitations:["No governed evidence establishes employee causality."],
    causality:"NOT_ESTABLISHED",
    actionExecuted:false,
    operationalMutation:false,
    causalConclusion:false,
  },projection.claims);

  const t1=()=>projectAtlasPhysicsRegistry([c2Entry],{mode:"REPLAY",cutoff:"2026-09-03T00:00:00Z"});
  const t2=()=>projectAtlasPhysicsRegistry([c2Entry],{mode:"REPLAY",cutoff:"2026-09-05T00:00:00Z"});

  it("derives explicit cutoff-relative evidence state and current-fact usability",()=>{
    expect(t1().propositions[0].evidenceHistory.map(item=>({id:item.classification.id,state:item.provenanceState,usable:item.usableAsCurrentFact}))).toEqual([{id:"class-original",state:"ACTIVE",usable:true}]);
    expect(t2().propositions[0].evidenceHistory.map(item=>({id:item.classification.id,state:item.provenanceState,usable:item.usableAsCurrentFact}))).toEqual([{id:"class-original",state:"SUPERSEDED",usable:false},{id:"class-correction",state:"CORRECTED",usable:false}]);
  });

  it("rejects both the UNKNOWN correction and superseded T1 value as current T2 facts",()=>{
    const projection=t2(),base={summary:"The current fact is asserted.",limitations:[],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false};
    expect(()=>validateAtlasGovernedReasoning({...base,claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The result is established.",supportingClaimIds:["physics-evidence:class-correction"]}]},projection.claims)).toThrow("unknown evidence");
    expect(()=>validateAtlasGovernedReasoning({...base,claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The verified result is 12.",supportingClaimIds:["physics-evidence:class-original"]}]},projection.claims)).toThrow("superseded evidence");
  });

  it("persists the complete T1 pre-correction material state",()=>{
    const projection=t1(),provenance=buildAtlasReasoningProvenance(reasoning(projection),projection.claims);
    expect(provenance).toMatchObject({reasoningMode:"GOVERNED_PHYSICS",turnMode:"REPLAY",effectiveCutoff:"2026-09-03T00:00:00.000Z",selectedPropositionIds:["prop-c2"],selectedVersionIds:["version-c2-1"],evidenceClassifications:[{classificationId:"class-original",state:"ACTIVE",usableAsCurrentFact:true}],materialConclusionClassification:"BOUNDED_WITH_UNCERTAINTY",uncertaintyClassification:"NOT_ESTABLISHED",unsupportedCausality:"NOT_ESTABLISHED",physicsMutation:false,learningMutation:false});
    expect(provenance.supportingBoundedClaimIds).toEqual(["physics-evidence:class-original","physics:prop-c2:v1"]);
    const context=buildAtlasAssistantContext({answer:"Bounded answer",model:"test-model",mode:"REPLAY",provenance});
    expect(JSON.parse(JSON.stringify(context))).toEqual({model:"test-model",reasoningMode:"REPLAY",physicsReasoning:provenance});
  });

  it("persists the T2 correction and supersession state",()=>{
    const projection=t2(),provenance=buildAtlasReasoningProvenance(reasoning(projection,true),projection.claims);
    expect(provenance.evidenceClassifications).toEqual([
      {classificationId:"class-correction",propositionId:"prop-c2",propositionVersion:1,relation:"AMBIGUOUS",state:"CORRECTED",usableAsCurrentFact:false,supersedesClassificationId:"class-original"},
      {classificationId:"class-original",propositionId:"prop-c2",propositionVersion:1,relation:"SUPPORTS",state:"SUPERSEDED",usableAsCurrentFact:false,supersedesClassificationId:null},
    ]);
    expect(provenance.materialConclusionClassification).toBe("CONTESTED");
  });

  it("replays T1 identically after T2 exists without future leakage",()=>{
    const before=t1(),after=t2(),replayed=t1();
    const first=buildAtlasReasoningProvenance(reasoning(before),before.claims);
    const later=buildAtlasReasoningProvenance(reasoning(after,true),after.claims);
    const again=buildAtlasReasoningProvenance(reasoning(replayed),replayed.claims);
    expect(compareAtlasReasoningProvenance(first,again)).toBe(true);
    expect(compareAtlasReasoningProvenance(first,later)).toBe(false);
    expect(replayed.claims.map(claim=>claim.id).join(" ")).not.toContain("class-correction");
    expect(replayed.propositions[0].publishedVersions.map(item=>item.id)).toEqual(["version-c2-1"]);
    expect(replayed.propositions[0].evidenceHistory[0]).toMatchObject({provenanceState:"ACTIVE",usableAsCurrentFact:true,classification:{sourceTruth:{kind:"NUMBER",value:12}}});
  });

  it("compares material replay rather than natural-language wording",()=>{
    const projection=t1(),first=reasoning(projection);
    const alternate=validateAtlasGovernedReasoning({...first,summary:"Different wording for the same bounded result.",claims:first.claims.map(claim=>({...claim,statement:claim.statement.replace("verified result","governed observation")}))},projection.claims);
    expect(compareAtlasReasoningProvenance(buildAtlasReasoningProvenance(first,projection.claims),buildAtlasReasoningProvenance(alternate,projection.claims))).toBe(true);
  });

  it("renders human-inspectable sections and bounded provenance",()=>{
    const projection=t1(),validated=reasoning(projection),provenance=buildAtlasReasoningProvenance(validated,projection.claims);
    const answer=renderAtlasGovernedReasoning(validated,provenance);
    for(const label of ["FACTS","HOUSE PHYSICS","INFERENCE","UNKNOWN / NOT ESTABLISHED","PROVENANCE"])expect(answer).toContain(label);
    expect(answer).toContain("class-original (ACTIVE)");
    expect(answer).toContain("Staff performance caused the result is not established.");
  });
});

describe("Atlas replay isolation",()=>{
  it("exposes only get_house_physics during replay",()=>expect(atlasReplayToolDefinitions.map(tool=>tool.name)).toEqual(["get_house_physics"]));
  it("keeps the current Atlas tool surface including memory",()=>expect(atlasToolDefinitions.map(tool=>tool.name)).toContain("save_private_memory"));
  it("allows the Physics reader during replay",()=>expect(()=>assertAtlasToolAllowed("get_house_physics",{mode:"REPLAY",cutoff:"2026-09-03T00:00:00.000Z"})).not.toThrow());
  it.each(["get_house_state","get_active_requirements","get_private_memories","save_private_memory"])("rejects %s during replay",name=>expect(()=>assertAtlasToolAllowed(name,{mode:"REPLAY",cutoff:"2026-09-03T00:00:00.000Z"})).toThrow("unavailable during time-T replay"));
  it("withholds private memory from replay instructions",()=>expect(buildAtlasInstructions({id:"owner",displayName:"Owner",role:"Owner"},{},["SECRET"],{mode:"REPLAY",cutoff:"2026-09-03T00:00:00.000Z"})).not.toContain("SECRET"));
  it("keeps private memory in ordinary current instructions",()=>expect(buildAtlasInstructions({id:"owner",displayName:"Owner",role:"Owner"},{},["[NOTE] Current"],{mode:"CURRENT",cutoff:null})).toContain("[NOTE] Current"));
  it("excludes prior current conversation from replay input",()=>expect(selectAtlasTurnMessages([{role:"user",content:"Current question"},{role:"assistant",content:"Future fact"},{role:"user",content:"Replay as-of 2026-09-03T00:00:00Z"}],{mode:"REPLAY",cutoff:"2026-09-03T00:00:00.000Z"})).toEqual([{role:"user",content:"Replay as-of 2026-09-03T00:00:00Z"}]));
  it("keeps conversation context in current mode",()=>expect(selectAtlasTurnMessages([{role:"user",content:"One"},{role:"assistant",content:"Two"}],{mode:"CURRENT",cutoff:null})).toHaveLength(2));
  it("withholds current screen identity during replay",()=>expect(buildAtlasInstructions({id:"owner",displayName:"Owner",role:"Owner"},{pathname:"/current",selectedEntityId:"future-id"},[],{mode:"REPLAY",cutoff:"2026-09-03T00:00:00.000Z"})).not.toContain("future-id"));
});
