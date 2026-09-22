import {randomUUID} from "node:crypto";
import type {OperationalInboundEvent,OperationalMessage} from "@/domain/operational-communications";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const SCOPE="operational-communications-v1";
export type OperationalCommunicationLedger={schemaVersion:1;messages:OperationalMessage[];inboundEvents:OperationalInboundEvent[];replayKeys:Record<string,string>};
const empty=():OperationalCommunicationLedger=>({schemaVersion:1,messages:[],inboundEvents:[],replayKeys:{}});
function normalize(value:unknown):OperationalCommunicationLedger{if(!value||typeof value!=="object"||Array.isArray(value))return empty();const row=value as Partial<OperationalCommunicationLedger>;return{schemaVersion:1,messages:Array.isArray(row.messages)?row.messages:[],inboundEvents:Array.isArray(row.inboundEvents)?row.inboundEvents:[],replayKeys:row.replayKeys&&typeof row.replayKeys==="object"&&!Array.isArray(row.replayKeys)?row.replayKeys:{}};}
export async function readOperationalCommunicationLedger(){const document=await getSharedDocument(SCOPE);return{revision:document?.revision??0,ledger:normalize(document?.state)};}
export async function mutateOperationalCommunicationLedger<T>(actor:string,update:(ledger:OperationalCommunicationLedger)=>{ledger:OperationalCommunicationLedger;result:T}){for(let attempt=0;attempt<8;attempt++){const current=await readOperationalCommunicationLedger(),next=update(structuredClone(current.ledger)),saved=await saveSharedDocument(SCOPE,next.ledger,current.revision,actor);if(saved.ok)return next.result;}throw new Error("Communication history changed while saving. Retry the operation.");}
export const newInboundEventId=()=>randomUUID();
