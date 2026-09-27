import {describe,expect,it} from "vitest";
import {detectAtlasReplayRequest,parseReplayCutoff,projectAtlasPhysicsRegistry,renderAtlasGovernedReasoning,validateAtlasGovernedReasoning,type AtlasBoundedClaim} from "@/domain/atlas-physics-reasoning";
import type {PhysicsEvidenceClassification,PhysicsPropositionVersion,PhysicsRegistryEntry} from "@/domain/house-physics";
import {assertAtlasToolAllowed,buildAtlasInstructions,selectAtlasTurnMessages} from "@/server/atlas-agent";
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
    {id:"physics-evidence:known",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:20},relation:"SUPPORTS",active:true,causalConclusion:false}},
    {id:"physics-evidence:unknown",kind:"EVIDENCE",data:{sourceTruth:{kind:"UNKNOWN"},relation:"AMBIGUOUS",active:true,causalConclusion:false}},
  ];
  const valid=(overrides:Record<string,unknown>={})=>({summary:"The governed record is bounded.",claims:[{kind:"GOVERNED_PHYSICS",statement:"The governed threshold is 20.",supportingClaimIds:["physics:prop-1:v1","physics-evidence:known"]}],limitations:[],actionExecuted:false,operationalMutation:false,causalConclusion:false,...overrides});
  it("accepts a fully bounded governed answer",()=>expect(validateAtlasGovernedReasoning(valid(),bounded).claims).toHaveLength(1));
  it("rejects an unknown claim ID",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",statement:"Known.",supportingClaimIds:["invented"]}]}),bounded)).toThrow("unknown claim ID"));
  it("rejects a material claim without support",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",statement:"Known.",supportingClaimIds:[]}]}),bounded)).toThrow("no bounded support"));
  it("rejects an unsupported number",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",statement:"The result is 999.",supportingClaimIds:["physics-evidence:known"]}]}),bounded)).toThrow("unsupported number"));
  it("rejects UNKNOWN converted to fact",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",statement:"The guest nationality is Mexico.",supportingClaimIds:["physics-evidence:unknown"]}]}),bounded)).toThrow("unknown evidence"));
  it("allows UNKNOWN stated as unknown",()=>expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"UNCERTAINTY",statement:"The value is unknown.",supportingClaimIds:["physics-evidence:unknown"]}]}),bounded).claims[0].kind).toBe("UNCERTAINTY"));
  it("rejects a hidden ambiguous relationship",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"FACT",statement:"The evidence establishes the answer.",supportingClaimIds:["physics-evidence:unknown"]}]}),bounded)).toThrow());
  it("allows ambiguity when made explicit",()=>expect(validateAtlasGovernedReasoning(valid({claims:[{kind:"UNCERTAINTY",statement:"The evidence is ambiguous.",supportingClaimIds:["physics-evidence:unknown"]}]}),bounded).claims).toHaveLength(1));
  it("rejects unsupported causality",()=>expect(()=>validateAtlasGovernedReasoning(valid({claims:[{kind:"INFERENCE",statement:"The intervention caused the result.",supportingClaimIds:["physics-evidence:known"]}]}),bounded)).toThrow("unsupported causality"));
  it("rejects claimed action execution",()=>expect(()=>validateAtlasGovernedReasoning(valid({actionExecuted:true}),bounded)).toThrow("read-only"));
  it("rejects claimed operational mutation",()=>expect(()=>validateAtlasGovernedReasoning(valid({operationalMutation:true}),bounded)).toThrow("read-only"));
  it("rejects claimed causal conclusion flag",()=>expect(()=>validateAtlasGovernedReasoning(valid({causalConclusion:true}),bounded)).toThrow("causal"));
  it("renders a natural answer with the no-action boundary",()=>expect(renderAtlasGovernedReasoning(validateAtlasGovernedReasoning(valid(),bounded))).toContain("No action was taken."));
  it("renders limitations when supplied",()=>expect(renderAtlasGovernedReasoning(validateAtlasGovernedReasoning(valid({limitations:["Evidence remains incomplete."]}),bounded))).toContain("Evidence remains incomplete."));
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
