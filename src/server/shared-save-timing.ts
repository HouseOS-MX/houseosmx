type ScopeClass='HOUSE'|'FRONT_DESK_ASSIGNMENTS';
export type SharedSaveContext={scopeClass:ScopeClass;expectedRevision:number};
type Phase='headers'|'body';
type Outcome='RECEIPT_CONFIRMED'|'CONFLICT_CONFIRMED'|'UNCONFIRMED';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const revision=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const clock=()=>{try{const n=performance.now();return Number.isFinite(n)?n:null}catch{return null}};
const elapsed=(start:number|null)=>{const end=clock();return start===null||end===null?null:Math.max(0,Math.round((end-start)*10)/10)};
const object=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;

/** One RPC-local summary, following action-timing's fail-safe diagnostic pattern.
 * Never retain payloads, actors, raw scope keys, URLs, credentials or error text.
 * A transport timeout is UNCONFIRMED even if the database may have committed.
 * No additional requests, retries, authority, response headers or persistence. */
export function createSharedSaveTrace(context:SharedSaveContext|undefined,body:unknown,requestId:string){
 try{
  if(!context||!['HOUSE','FRONT_DESK_ASSIGNMENTS'].includes(context.scopeClass)||!revision(context.expectedRevision)||typeof body!=='string'||!uuid.test(requestId))return;
  const scopeClass=context.scopeClass,expectedRevision=context.expectedRevision,requestBytes=Buffer.byteLength(body,'utf8'),started=clock();
  const scope=scopeClass==='HOUSE'?'house':'frontdesk-assignment-history';
  let status:number|null=null,upstreamRequestId:string|undefined,responseBytes:number|null=null,returnedRevision:number|null=null;
  let outcome:Outcome='UNCONFIRMED',finished=false;
  const phases:Record<Phase,number|null>={headers:null,body:null};
  return {
   async measure<T>(phase:Phase,run:()=>Promise<T>):Promise<T>{
    const start=clock();try{return await run()}finally{try{phases[phase]=elapsed(start)}catch{/* Diagnostics cannot replace the original result. */}}
   },
   response(code:number,upstream:unknown){try{status=Number.isInteger(code)&&code>=100&&code<=599?code:null;if(typeof upstream==='string'&&uuid.test(upstream))upstreamRequestId=upstream}catch{/* Optional correlation only. */}},
   body(text:string){try{responseBytes=Buffer.byteLength(text,'utf8')}catch{/* Optional size only. */}},
   receipt(value:unknown){try{
    if(status!==200)return;
    const result=object(value),document=object(result?.ok===true?result.document:result?.ok===false?result.current:null);
    if(!document||document.scope!==scope||!revision(document.revision))return;
    if(result?.ok===true&&document.revision===expectedRevision+1){outcome='RECEIPT_CONFIRMED';returnedRevision=document.revision;}
    else if(result?.ok===false&&document.revision!==expectedRevision){outcome='CONFLICT_CONFIRMED';returnedRevision=document.revision;}
   }catch{/* Malformed replies remain unconfirmed. */}},
   finish(){if(finished)return;finished=true;try{
    console.info(JSON.stringify({event:'shared_save_timing',scopeClass,requestId,...(upstreamRequestId?{upstreamRequestId}:{}),expectedRevision,returnedRevision,requestBytes,responseBytes,status,headersMs:phases.headers,bodyMs:phases.body,elapsedMs:elapsed(started),outcome}));
   }catch{/* Logger/clock failures cannot retry a write or alter its response. */}},
  };
 }catch{return undefined;}
}

export function measureSharedSavePhase<T>(trace:ReturnType<typeof createSharedSaveTrace>,phase:Phase,run:()=>Promise<T>):Promise<T>{return trace?trace.measure(phase,run):run();}
