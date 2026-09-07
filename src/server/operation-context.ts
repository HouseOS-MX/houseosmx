import {AsyncLocalStorage} from "node:async_hooks";
import type {Requirement} from "@/domain/requirement";
import type {SharedDocument} from "@/server/house-db";
import {prepareSharedCommit,type SharedWrite,type CommitEvent,type PreparedEvent} from "@/server/shared-commit";

export type RequirementWrite={key:string;expected:Requirement|null;state?:Requirement};

/** A request-local write set. No database transaction is held across awaits. */
export class OperationContext{
 private documents=new Map<string,SharedDocument|null>();
 private originalDocuments=new Map<string,SharedDocument|null>();
 private documentLoads=new Map<string,Promise<SharedDocument|null>>();
 private requirements=new Map<string,Requirement|null>();
 private originalRequirements=new Map<string,Requirement|null>();
 private requirementLoads=new Map<string,Promise<Requirement|null>>();
 private changedDocuments=new Set<string>();
 private changedRequirements=new Set<string>();
 readonly events:PreparedEvent[]=[];

 async readDocument(scope:string,load:()=>Promise<SharedDocument|null>){
  if(!this.documentLoads.has(scope))this.documentLoads.set(scope,load().then(doc=>{
   this.originalDocuments.set(scope,structuredClone(doc));this.documents.set(scope,structuredClone(doc));return doc;
  }));
  await this.documentLoads.get(scope);return structuredClone(this.documents.get(scope)??null);
 }
 async readRequirement(key:string,load:()=>Promise<Requirement|null>){
  if(!this.requirementLoads.has(key))this.requirementLoads.set(key,load().then(row=>{
   this.originalRequirements.set(key,structuredClone(row));this.requirements.set(key,structuredClone(row));return row;
  }));
  await this.requirementLoads.get(key);return structuredClone(this.requirements.get(key)??null);
 }
 async stageDocuments(writes:readonly SharedWrite[],actor:string,events:readonly CommitEvent[],load:(scope:string)=>Promise<SharedDocument|null>){
  const prepared=prepareSharedCommit(writes,actor,events);
  for(const write of writes){const current=await this.readDocument(write.scope,()=>load(write.scope));
   if((current?.revision||0)!==write.expectedRevision)return{ok:false as const,conflictScope:write.scope,current};
  }
  const documents:SharedDocument[]=[],stamp=new Date().toISOString();
  for(const write of writes){if(write.assertOnly)continue;
   const document={scope:write.scope,revision:write.expectedRevision+1,state:structuredClone(write.state),updatedAt:stamp,updatedBy:actor};
   this.documents.set(write.scope,document);this.changedDocuments.add(write.scope);documents.push(structuredClone(document));
  }
  this.events.push(...prepared);return{ok:true as const,documents};
 }
 async stageRequirement(row:Requirement,load:()=>Promise<Requirement|null>){
  const current=await this.readRequirement(row.key,load);
  if(current&&current.id!==row.id)throw new Error("Requirement identity cannot change within an operation.");
  this.requirements.set(row.key,structuredClone(row));this.changedRequirements.add(row.key);return structuredClone(row);
 }
 stageEvent(event:PreparedEvent){this.events.push(structuredClone(event));return event;}
 get writes():SharedWrite[]{return [...this.originalDocuments].map(([scope,doc])=>this.changedDocuments.has(scope)
  ?{scope,expectedRevision:doc?.revision||0,state:structuredClone(this.documents.get(scope)!.state)}
  :{scope,expectedRevision:doc?.revision||0,assertOnly:true});}
 get requirementWrites():RequirementWrite[]{return [...this.originalRequirements].map(([key,expected])=>({key,expected:structuredClone(expected),...(this.changedRequirements.has(key)?{state:structuredClone(this.requirements.get(key)!)}:{})}));}
 get hasChanges(){return this.changedDocuments.size>0||this.changedRequirements.size>0||this.events.length>0;}
}

export const operationContext=new AsyncLocalStorage<OperationContext>();

