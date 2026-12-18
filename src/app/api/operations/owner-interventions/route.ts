import {isDeepStrictEqual} from 'node:util';
import {BUSINESS_PLAN_PROPERTY,canReadBusinessPlan} from '@/domain/business-plan';
import {appendIntervention,dayInMexico,validLog,type InterventionLog} from '@/domain/owner-interventions';
import {authorizeDataAccess} from '@/server/data-access';
import {getSharedDocumentRaw,saveSharedDocument} from '@/server/house-store';

export const runtime='nodejs',dynamic='force-dynamic';
// Outside the generic shared route allowlist. Only a private import can bind the account.
const scope='owner-interventions-v1:'+BUSINESS_PLAN_PROPERTY;
type PrivateLog=InterventionLog & {version:1;propertyId:string;ownerUserId:string};
const reply=(status:number,body:object={})=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
function view(log:PrivateLog,revision:number){
 return reply(200,{entries:log.entries,decisions:log.decisions,revision,today:dayInMexico(new Date())});
}
async function handle(request?:Request){
 try{
  const access=await authorizeDataAccess(['HOUSE_OVERVIEW_VIEW']);
  if('response'in access)return access.response;
  if(!canReadBusinessPlan(access.user,access.profile))return reply(403);
  if(request&&(request.headers.get('origin')!==new URL(request.url).origin||
   request.headers.get('content-type')?.split(';')[0]!=='application/json'))return reply(403);
  const doc=await getSharedDocumentRaw(scope);
  const log=doc?.state as PrivateLog|undefined;
  if(!doc||!log||!log.ownerUserId||log.propertyId!==BUSINESS_PLAN_PROPERTY||log.version!==1)return reply(503);
  if(log.ownerUserId!==access.user.id)return reply(403);
  if(!validLog(log))return reply(503);
  if(!request)return view(log,doc.revision);
  const raw=await request.text();
  if(raw.length>16000)return reply(413);
  let body;
  try{body=JSON.parse(raw)}catch{return reply(400)}
  if(!body||typeof body!=='object'||!Number.isSafeInteger(body.revision))return reply(400);
  if(body.revision!==doc.revision)return reply(409);
  const change=appendIntervention(log,body,new Date());
  if(!change)return reply(400);
  const next={...log,...change};
  const saved=await saveSharedDocument(scope,next,doc.revision,access.user.id);
  if(!saved.ok)return reply(409);
  const readback=await getSharedDocumentRaw(scope);
  if(!readback||readback.revision!==doc.revision+1||!isDeepStrictEqual(readback.state,next))return reply(503);
  return view(next,readback.revision);
 }catch{return reply(503)}
}
export function GET(){return handle()}
export function POST(request:Request){return handle(request)}
