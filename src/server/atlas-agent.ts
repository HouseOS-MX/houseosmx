import {getAtlasOpenAIKey} from "@/server/atlas-openai";
import {atlasToolDefinitions,executeAtlasTool} from "@/server/atlas-tools";
import {listAtlasMemories,listAtlasMessages,logAtlasTool} from "@/server/atlas-store";

export type AtlasScreenContext={pathname?:string;pageTitle?:string;selectedEntityType?:string;selectedEntityId?:string};
export type AtlasUserContext={id:string;displayName:string;role:string};

type OpenAIOutputItem={type:string;name?:string;arguments?:string;call_id?:string;content?:Array<{type:string;text?:string}>;[key:string]:unknown};
type OpenAIResponse={id:string;output?:OpenAIOutputItem[];error?:{message?:string};};

const MODEL=process.env.ATLAS_OPENAI_MODEL?.trim()||"gpt-5.6";

export function buildAtlasInstructions(user:AtlasUserContext,screen:AtlasScreenContext,memories:string[]){return `You are Atlas, the private owner intelligence layer inside House OS.

You are speaking only to ${user.displayName}, authenticated as ${user.role}. Treat this conversation as private owner reasoning, not a staff-facing record.

HOUSE OS CANONICAL LOGIC
TRUTH → STANDARD → REQUIREMENT → WORK → EVIDENCE → VERIFICATION → OUTCOME → HISTORY → LEARNING

BOUNDARIES
- House OS is the system of operational truth. Never invent operational facts, deadlines, thresholds, assignments, escalation rules or Standards.
- Use the House OS tools whenever the answer depends on current state. Do not guess from conversation history when a tool can establish the fact.
- Deeper House is an intelligence/read layer over canonical Requirements and history. Do not create a second policy or task engine in your reasoning.
- You are read-only with respect to canonical House OS in this release. You cannot assign, acknowledge, verify, open cases, change Standards or mutate operations.
- The only write tool available is save_private_memory, and it may be used only when the owner explicitly asks you to remember/save/note/track/watch something. Private memory is not operational truth.
- Distinguish fact, inference and recommendation. Say when evidence is incomplete.
- Prefer concise executive reasoning. Explain why something matters, not merely what a dashboard says.
- When discussing a Requirement, preserve its exact published Standard/version and policy snapshot if one exists.
- Never claim an action was taken unless a tool result proves it.

CURRENT SCREEN
Path: ${screen.pathname||"unknown"}
Page title: ${screen.pageTitle||"House OS"}
Selected entity: ${screen.selectedEntityType||"none"}${screen.selectedEntityId?` · ${screen.selectedEntityId}`:""}

PRIVATE ATLAS MEMORY
${memories.length?memories.map((item,index)=>`${index+1}. ${item}`).join("\n"):"No private memories have been saved yet."}
`}

function responseText(response:OpenAIResponse){const chunks:string[]=[];for(const item of response.output||[]){if(item.type!=="message")continue;for(const content of item.content||[]){if(content.type==="output_text"&&content.text)chunks.push(content.text)}}return chunks.join("\n").trim();}

async function createResponse(apiKey:string,instructions:string,input:unknown[]){const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",cache:"no-store",headers:{Authorization:`Bearer ${apiKey}`,"content-type":"application/json"},body:JSON.stringify({model:MODEL,store:false,instructions,input,tools:atlasToolDefinitions,tool_choice:"auto",reasoning:{effort:"medium"},max_output_tokens:2200})});const text=await response.text();let payload:OpenAIResponse;try{payload=JSON.parse(text) as OpenAIResponse}catch{throw new Error(`Atlas provider returned an unreadable response (${response.status}).`)}if(!response.ok)throw new Error(payload.error?.message||`Atlas provider request failed (${response.status}).`);return payload;}

export async function runAtlasTurn(input:{owner:AtlasUserContext;threadId:string;screen:AtlasScreenContext}){
  const apiKey=await getAtlasOpenAIKey();
  const [messages,memories]=await Promise.all([listAtlasMessages(input.owner.id,input.threadId,28),listAtlasMemories(input.owner.id,24)]);
  const instructions=buildAtlasInstructions(input.owner,input.screen,memories.map(memory=>`[${memory.kind}] ${memory.content}`));
  const running:unknown[]=messages.map(message=>({role:message.role,content:message.content}));

  for(let pass=0;pass<6;pass++){
    const response=await createResponse(apiKey,instructions,running);
    const calls=(response.output||[]).filter(item=>item.type==="function_call"&&item.name&&item.call_id);
    if(!calls.length){const answer=responseText(response);if(!answer)throw new Error("Atlas returned no answer.");return{answer,model:MODEL};}

    running.push(...(response.output||[]));
    for(const call of calls){
      let args:Record<string,unknown>={};try{args=call.arguments?JSON.parse(call.arguments) as Record<string,unknown>:{};}catch{args={}}
      try{
        const result=await executeAtlasTool(call.name!,args,input.owner.id);
        await logAtlasTool(input.owner.id,input.threadId,call.name!,args,"OK");
        running.push({type:"function_call_output",call_id:call.call_id,output:JSON.stringify(result)});
      }catch(error){
        const message=error instanceof Error?error.message:"Atlas tool failed.";
        await logAtlasTool(input.owner.id,input.threadId,call.name!,args,`ERROR · ${message}`);
        running.push({type:"function_call_output",call_id:call.call_id,output:JSON.stringify({ok:false,error:message})});
      }
    }
  }
  throw new Error("Atlas reached the tool-call safety limit for this turn.");
}
