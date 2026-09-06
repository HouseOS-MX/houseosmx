import {OperationContext,operationContext} from "@/server/operation-context";
import {saveSharedDocuments} from "@/server/house-store";

/** Rebuild the whole command after conflicts; no intermediate write is durable. */
export async function runGuestMomentTransaction<T>(actor:string,command:()=>Promise<T>):Promise<T>{
 if(operationContext.getStore())return command();
 for(let attempt=0;attempt<4;attempt++){
  const context=new OperationContext();
  const value=await operationContext.run(context,command);
  if(!context.hasChanges)return value;
  const result=await saveSharedDocuments(context.writes,actor,context.events,context.requirementWrites);
  if(result.ok)return value;
 }
 throw new Error("Guest Moment or related work changed on another device. Try again.");
}

