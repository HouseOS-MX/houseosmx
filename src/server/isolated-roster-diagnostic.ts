import {timingSafeEqual} from 'node:crypto';
type Dependencies={readLease:()=>Promise<{state:unknown}|null>;request:typeof fetch;env:NodeJS.ProcessEnv};
const technical=new Set(("the a an this that is are was were be been not no none your you have has do does did can cannot could should must to for from of in on with without and or but only all any included supplied provided required missing invalid unsupported supported parameter parameters property properties propertyids status in_house endpoint method request response api key keys token access_token access authorization authentication authorized unauthorized forbidden permission permissions access denied expired active inactive connection user account group groups available unavailable availability enabled disabled scope scopes subscription plan feature error failed failure invalid_request invalid_parameter invalid_parameters access_denied server_error invalid_token invalid_client unauthorized_client unsupported_grant_type too many requests rate limit exceeded quota operation perform allowed not_allowed oauth oauth2 bearer v1 v2 v3 needs need requires require using use valid match matches passed string integer array boolean value values empty format format_error format-error filter filters code message resource owner server approved anymore fully completed accessing canceled cancelled details found find list guest guests by getguestsbyfilter propertyid id ids").split(/\s+/));
const parameterNames=['propertyIDs','propertyID','status','reservationID','roomID','guestName','checkInFrom','checkInTo','checkOutFrom','checkOutTo','pageNumber','pageSize'];
const parameters=new Map(parameterNames.map(name=>[name.toLowerCase(),name]));
for(const word of ['one','following','least','either','s'])technical.add(word);
function redactExplanation(raw:string){
 const assignment=new RegExp(`\\b(${parameterNames.join('|')}|authorization|x-api-key|access_token|refresh_token|password)\\b["']?\\s*[:=]\\s*(?:"[^"]*"|'[^']*'|\\[[^\\]]*\\]|[^,;\\n]+)`,'gi');
 const safe=raw.replace(assignment,'$1=[redacted]').replace(/\b(?:value|values)\s+(?:"[^"]*"|'[^']*')/gi,'value [redacted]').replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi,'[redacted]').replace(/https?:\/\/\S+|\S+@\S+|[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*/g,'[redacted]');
 // Preserve quoted parameter names/lists, never quoted arbitrary values or names.
 const quoted=safe.replace(/(["'])([^"']*)\1/g,(whole,_quote:string,inside:string)=>parameters.has(inside.toLowerCase())?whole:'[redacted]');
 const names=[...new Set((quoted.match(/[A-Za-z_][A-Za-z_-]*/g)??[]).flatMap(word=>parameters.has(word.toLowerCase())?[parameters.get(word.toLowerCase())!]:[]))];
 const tokens=quoted.match(/\[redacted\]|[A-Za-z_][A-Za-z_-]*|["'()[\],/:.]/g)??[];
 const message=tokens.slice(0,160).map(word=>word==='[redacted]'?word:parameters.get(word.toLowerCase())??(technical.has(word.toLowerCase())?word.toLowerCase():/^["'()[\],/:.]$/.test(word)?word:'[redacted]')).join(' ').replace(/(?:\[redacted\] ?){2,}/g,'[redacted] ').trim();
 return{technicalMessage:message||'No safely reportable technical message.',parameterNames:names};
}
function providerRequestId(response:Response,payload:Record<string,unknown>,apiKey:string){
 const candidates=[response.headers.get('x-request-id'),response.headers.get('request-id'),response.headers.get('x-correlation-id'),payload.requestID,payload.requestId,payload.request_id];
 return candidates.find((value):value is string=>typeof value==='string'&&value!==apiKey&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/.test(value))??null;
}
export function explainRejection(payload:unknown,status:number){
 const x=payload&&typeof payload==='object'?payload as Record<string,unknown>:{};
 const e=x.error&&typeof x.error==='object'?x.error as Record<string,unknown>:{};
 const raw=[x.message,x.error_description,e.message,typeof x.error==='string'?x.error:null].filter(v=>typeof v==='string').join(' ').slice(0,4000);
 const code=typeof x.code==='string'?x.code:typeof x.error==='string'?x.error:'';
 // Only a fixed technical vocabulary leaves this process. Identifiers, numbers,
 // contacts, URLs, names and arbitrary provider text are never returned/logged.
 let category='UNKNOWN';
 if(status===429||/too many requests|rate limit|quota exceeded/i.test(raw))category='QUOTA';
 else if(status===401||status===403)category='AUTHENTICATION_OR_ACCESS';
 else if(/user who approved.*not active/i.test(raw))category='CONNECTION_INACTIVE';
 else if(/none of the included property.*match/i.test(raw))category='PROPERTY_ACCESS';
 else if(/property.*invalid status/i.test(raw))category='PROPERTY_INACTIVE';
 else if(/(?:api key|authentication method).*not supported|only.*oauth/i.test(raw))category='AUTHENTICATION_METHOD';
 else if(/(?:parameter|propertyIDs|status).*(?:invalid|required|missing|unsupported)|(?:invalid|missing|required).*parameter/i.test(raw))category='PARAMETERS';
 else if(/permission|not authorized|access denied|not allowed/i.test(raw))category='ACCESS_RESTRICTION';
 else if(/endpoint.*(?:unavailable|not supported|disabled)|method not allowed/i.test(raw))category='ENDPOINT_AVAILABILITY';
 return{category,...redactExplanation(raw),technicalCode:technical.has(code.toLowerCase())?code.toLowerCase():code?'[redacted]':null};
}
export function createRosterDiagnostic(deps:Dependencies){
 let attempted=false;
 return async(request:Request)=>{
  const secret=deps.env.CRON_SECRET?.trim(),expected=secret?Buffer.from('Bearer '+secret):null,actual=Buffer.from(request.headers.get('authorization')||'');
  if(deps.env.VERCEL_ENV!=='production'||!expected||expected.length!==actual.length||!timingSafeEqual(expected,actual))return new Response(null,{status:404});
  const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
  if(request.method!=='POST'||new URL(request.url).search)return reply({ok:false,category:'INVALID_DIAGNOSTIC_REQUEST'},400);
  const propertyId=deps.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
  if(propertyId!=='8335835769864192'||!deps.env.CLOUDBEDS_API_KEY?.trim())return reply({ok:false,category:'CONFIGURATION'},503);
  if(attempted)return reply({ok:false,category:'ALREADY_ATTEMPTED'},409);
  const started=Date.now(),controller=new AbortController();
  const timeout=new Promise<Response>(resolve=>{controller.signal.addEventListener('abort',()=>resolve(reply({ok:false,category:'TIMEOUT',attemptCount:attempted?1:0,durationMs:Date.now()-started},504)),{once:true});});
  const timer=setTimeout(()=>controller.abort(),15000);
  const work=(async()=>{
   try{
    // Node/Next represents even a zero-byte POST as a stream. Reject actual
    // input bytes, not the existence of that stream; keep this inside the deadline.
    if(request.body){const reader=request.body.getReader();try{while(true){const part=await reader.read();if(part.done)break;if(part.value.byteLength){await reader.cancel();return reply({ok:false,category:'INVALID_DIAGNOSTIC_REQUEST'},400);}}}finally{reader.releaseLock();}}
    if(controller.signal.aborted)return reply({ok:false,category:'TIMEOUT'},504);
    const lease=await deps.readLease();if(controller.signal.aborted)return reply({ok:false,category:'TIMEOUT'},504);
    const value=lease?.state as {cooldownUntil?:string;expiresAt?:string}|undefined;
    const eligible=Math.max(Date.parse(value?.cooldownUntil||'')||0,Date.parse(value?.expiresAt||'')||0);
    if(eligible>Date.now())return reply({ok:false,category:'COOLDOWN_OR_ACTIVE_PRODUCER',eligibleAt:new Date(eligible).toISOString(),attemptCount:0},409);
    if(attempted)return reply({ok:false,category:'ALREADY_ATTEMPTED'},409);
    attempted=true;
    const url=new URL('https://api.cloudbeds.com/api/v1.3/getGuestsByFilter');
    url.searchParams.set('propertyIDs',propertyId);url.searchParams.set('status','in_house');url.searchParams.set('pageNumber','1');url.searchParams.set('pageSize','100');
    const response=await deps.request(url,{method:'GET',redirect:'error',cache:'no-store',signal:controller.signal,headers:{accept:'application/json','x-api-key':deps.env.CLOUDBEDS_API_KEY!.trim(),'X-PROPERTY-ID':propertyId}});
    const reader=response.body?.getReader();let bytes=0;const chunks:Uint8Array[]=[];
    if(reader)while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>2_000_000){await reader.cancel();return reply({ok:false,category:'RESPONSE_TOO_LARGE',httpStatus:response.status,attemptCount:1},502);}chunks.push(part.value);}
    let data:unknown;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply({ok:false,category:'INVALID_JSON',httpStatus:response.status,attemptCount:1},502);}
    const record=data&&typeof data==='object'?data as Record<string,unknown>:{};
    const requestId=providerRequestId(response,record,deps.env.CLOUDBEDS_API_KEY!.trim());
    if(!response.ok||record.success===false)return reply({ok:false,httpStatus:response.status,requestId,attemptCount:1,durationMs:Date.now()-started,...explainRejection(data,response.status)},502);
    const rows=Array.isArray(data)?data:Array.isArray(record.data)?record.data:Array.isArray(record.guests)?record.guests:null;
    if(!rows)return reply({ok:false,category:'UNRECOGNIZED_SUCCESS_SHAPE',httpStatus:response.status,attemptCount:1},502);
    return reply({accepted:true,httpStatus:response.status,requestId,rowCount:rows.length});
   }catch{return reply({ok:false,category:controller.signal.aborted?'TIMEOUT':'TRANSPORT_OR_METADATA_FAILURE',attemptCount:attempted?1:0,durationMs:Date.now()-started},502);}
  })();
  try{return await Promise.race([work,timeout]);}finally{clearTimeout(timer);}
 };
}
