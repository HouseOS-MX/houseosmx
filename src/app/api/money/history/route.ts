import {withHumanAttribution} from '@/server/human-attribution-context';
import {historicalImportAccess,assertReviewedHistory} from '@/server/historical-import-permit';
import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {getSharedDocument,saveSharedDocument,sessionUser} from '@/server/house-store';
import {normalizeHistoricalImport,appendHistoricalImport} from '@/server/historical-financial-import';
import {historicalBenchmark,type HistoricalMetric,type HistoricalStore} from '@/domain/historical-financial';
export const runtime='nodejs';export const dynamic='force-dynamic';
const property=()=>process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const scope=()=>`historical-financial:${property()}`;
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
class HistoryError extends Error{constructor(message:string,public status:number){super(message)}}
async function access(){const jar=await cookies(),user=await sessionUser(jar.get('houseos_session')?.value);if(!user)throw new HistoryError('Sign in to view financial history.',401);const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,property())||!(['MONEY_CONTROL','GUEST_BALANCE_VIEW','OWNER_FINANCIAL_PULSE'] as const).some(p=>hasPermission(profile,p)))throw new HistoryError('Financial view and property access required.',403);return{user,profile}}
async function load(){const document=await getSharedDocument(scope());if(document&&((document.state as HistoricalStore)?.version!==1||!Array.isArray((document.state as HistoricalStore)?.imports)))throw new Error('Historical storage format unavailable.');return{revision:document?.revision??0,state:(document?.state as HistoricalStore|undefined)??{version:1 as const,imports:[]}}}
const failure=(e:unknown)=>json({ok:false,error:e instanceof HistoryError?e.message:'Historical storage unavailable. No import success is confirmed.'},e instanceof HistoryError?e.status:503);
export async function GET(request:Request){try{const{profile,user}=await access(),q=new URL(request.url).searchParams,loaded=await load();
 if(q.has('raw')){if(!hasPermission(profile,'MONEY_CONTROL'))throw new HistoryError('MONEY_CONTROL required for original source download.',403);const source=loaded.state.imports.find(x=>x.id===q.get('raw'));if(!source)throw new HistoryError('Source not found.',404);return new Response(Buffer.from(source.rawBase64,'base64'),{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="historical-source.csv"','cache-control':'no-store'}})}
 const source=q.has('source')?loaded.state.imports.find(x=>x.id===q.get('source')):loaded.state.imports.at(-1);if(q.has('source')&&!source)throw new HistoryError('Source version not found.',404);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 let benchmark;try{benchmark=historicalBenchmark(source,q.get('asOf')||today,q.get('period')||'TODAY',q.get('method')||'PRIOR_YEAR',(q.get('metric')||'receptionCollections') as HistoricalMetric,q.get('from')??undefined,q.get('to')??undefined)}catch(e){throw new HistoryError(e instanceof Error?e.message:'Invalid comparison.',400)}
 return json({ok:true,revision:loaded.revision,canImport:hasPermission(profile,'MONEY_CONTROL')&&!!historicalImportAccess(user.id,property()),canDownload:hasPermission(profile,'MONEY_CONTROL'),imports:loaded.state.imports.map(s=>({id:s.id,filename:s.filename,hash:s.sourceHash,days:s.days.length,importedAt:s.importedAt})),benchmark,warnings:source?.warnings??[],expenseRows:source?.expenses.length??0,sourceDays:source?.days??[]});
 }catch(e){return failure(e)}}
async function postHandler(request:Request){try{const{profile,user}=await access();if(!hasPermission(profile,'MONEY_CONTROL'))throw new HistoryError('MONEY_CONTROL required. Nothing imported.',403);const permit=historicalImportAccess(user.id,property());if(!permit)throw new HistoryError('Historical import is disabled or this actor has no active bounded import permit. Nothing imported.',403);
 const text=await request.text();if(text.length>400_000)throw new HistoryError('Source request too large.',413);let body;try{body=JSON.parse(text)}catch{throw new HistoryError('Invalid import request.',400)}
 if(!body||typeof body.rawBase64!=='string'||typeof body.filename!=='string'||!Number.isInteger(body.expectedRevision)||body.expectedRevision<0||body.year!==2025||body.currency!=='MXN'||body.confirmedMetadata!==true||Object.keys(body).some(k=>!['rawBase64','filename','expectedRevision','year','currency','confirmedMetadata'].includes(k)))throw new HistoryError('Confirm the reviewed 2025 / MXN source metadata and provide an expected revision.',400);
 let source;try{source=normalizeHistoricalImport({...body,propertyId:property(),actor:{id:user.id,name:user.displayName}},new Date().toISOString())}catch(e){throw new HistoryError(e instanceof Error?e.message:'Invalid source.',400)}
 try{assertReviewedHistory(source)}catch(e){throw new HistoryError(e instanceof Error?e.message:'Reviewed source mismatch.',400)}
 source.importAuthorization={...permit,capability:'MONEY_CONTROL',authorizedAt:source.importedAt};
 const loaded=await load();if(!historicalImportAccess(user.id,property()))throw new HistoryError('Import permit expired. Nothing imported.',403);
 const result=appendHistoricalImport(loaded.state,source);if(!result.created)return json({ok:true,alreadyImported:true,id:result.source.id,revision:loaded.revision,message:'Source already imported. No duplicate history created.'});
 if(loaded.state.imports.length)throw new HistoryError('Historical scope is not empty. A separate review is required; nothing imported.',409);
 if(loaded.revision!==body.expectedRevision)throw new HistoryError('Historical history changed. Refresh before importing; nothing saved.',409);
 const saved=await saveSharedDocument(scope(),result.state,loaded.revision,user.id);if(!saved.ok)throw new HistoryError('Concurrent historical import. Refresh before retrying; no success confirmed.',409);
 return json({ok:true,alreadyImported:false,id:source.id,revision:saved.document.revision,message:'Historical reference imported. Current financial records were not changed.'});
 }catch(e){return failure(e)}}


export const POST=withHumanAttribution(postHandler);
