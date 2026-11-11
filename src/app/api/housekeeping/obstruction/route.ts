import {withHumanAttribution} from '@/server/human-attribution-context';
import {authorizeDataAccess} from '@/server/data-access';
import {actOnCleaningObstruction,type ObstructionCommand} from '@/server/cleaning-obstruction';
export const runtime='nodejs';
export const dynamic='force-dynamic';
async function post(request:Request){
 const body=await request.json().catch(()=>null);
 if(!body||!['REPORT','CLEAR'].includes(body.action))return Response.json({error:'REPORT or CLEAR is required.'},{status:400});
 const auth=await authorizeDataAccess(body.action==='REPORT'?['CLEANING_START']:['BED_DISCREPANCY_RECONCILE']);
 if('response'in auth)return auth.response;
 if(Object.keys(body).some(k=>!['action','date','workId','operationId','reason','note','caseId','expectedVersion'].includes(k)))return Response.json({error:'Unsupported obstruction fields.'},{status:400});
 if(typeof body.date!=='string'||typeof body.workId!=='string'||typeof body.operationId!=='string'||typeof body.note!=='string')return Response.json({error:'Dated work, operation ID and note are required.'},{status:400});
 return actOnCleaningObstruction(body as ObstructionCommand,auth.user,auth.profile);
}
export const POST=withHumanAttribution(post);

